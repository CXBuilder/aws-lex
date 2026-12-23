// Read-only checks for Lex bots on an Amazon Connect instance. The AWS SDK comes with the Lambda runtime.
import { ConnectClient, paginateListBots, paginateListInstanceAttributes, paginateListIntegrationAssociations } from '@aws-sdk/client-connect';
import { GetRolePolicyCommand, IAMClient, paginateListRolePolicies } from '@aws-sdk/client-iam';
import { DescribeBotAliasCommand, DescribeResourcePolicyCommand, LexModelsV2Client } from '@aws-sdk/client-lex-models-v2';
import { GetAssistantCommand, QConnectClient } from '@aws-sdk/client-qconnect';

const retry = { maxAttempts: 8 };
const connect = new ConnectClient(retry);
const iam = new IAMClient(retry);
const lex = new LexModelsV2Client(retry);
const wisdom = new QConnectClient(retry);

const STREAMING_ACTION = 'lex:RecognizeMessageAsync';
const SAVE_AGAIN =
  'In the AWS console, open the instance, choose Flows, turn on "Enable Lex Bot Management in Amazon Connect" and choose Save, even if it is already on. The API and CloudFormation set only the switch, not the IAM policies.';

const list = value => (value === undefined ? [] : [value].flat());

async function collect(pages, key) {
  const items = [];
  for await (const page of pages) items.push(...(page[key] ?? []));
  return items;
}

/** Does an IAM action or resource pattern cover a value? */
export function covers(pattern, value) {
  const regex = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${regex}$`, 'i').test(value);
}

/** Does the alias's resource policy let this instance stream messages? */
export function allowsStreaming(policy, instanceArn) {
  return list(policy.Statement).some(statement => {
    if (statement.Effect !== 'Allow') return false;
    const services = list(statement.Principal?.Service);
    if (statement.Principal !== '*' && !services.includes('connect.amazonaws.com')) return false;
    if (!list(statement.Action).some(action => covers(action, STREAMING_ACTION))) return false;
    const sources = Object.values(statement.Condition ?? {}).flatMap(test =>
      Object.entries(test).filter(([key]) => key.toLowerCase() === 'aws:sourcearn').flatMap(([, arns]) => list(arns))
    );
    return sources.length === 0 || sources.some(source => covers(source, instanceArn));
  });
}

async function checkBotManagement({ instanceId, account, instanceArn }, findings) {
  const associations = await collect(
    paginateListIntegrationAssociations({ client: connect }, { InstanceId: instanceId, IntegrationType: 'WISDOM_ASSISTANT' }),
    'IntegrationAssociationSummaryList'
  );
  if (!associations.length) {
    findings.notes.push(`Instance ${instanceArn} has no AI agents assistant, so the bot management policies were not checked.`);
    return;
  }

  const role = `AWSServiceRoleForLexV2Bots_AmazonConnect_${account}`;
  let names;
  try {
    names = await collect(paginateListRolePolicies({ client: iam }, { RoleName: role }), 'PolicyNames');
  } catch (error) {
    if (error.name !== 'NoSuchEntityException') throw error;
    findings.problems.push(`Lex Bot Management is on, but its role ${role} does not exist. ${SAVE_AGAIN}`);
    return;
  }

  const read = async name => {
    if (!names.includes(name)) return undefined;
    const { PolicyDocument } = await iam.send(new GetRolePolicyCommand({ RoleName: role, PolicyName: name }));
    return decodeURIComponent(PolicyDocument);
  };

  // Connect names the policies after the instance.
  const access = `AmazonLexV2QinConnectPolicy${instanceId}`;
  const encryption = `AmazonLexV2QinConnectKmsCMKPolicy${instanceId}`;
  const accessPolicy = await read(access);
  const encryptionPolicy = await read(encryption);
  for (const { IntegrationArn: assistantArn } of associations) {
    const assistantId = assistantArn.split('/')[1];
    if (accessPolicy === undefined) {
      findings.problems.push(`Role ${role} has no policy ${access}, so bots built in the Connect admin website cannot use AI agents. ${SAVE_AGAIN}`);
    } else if (!accessPolicy.includes(assistantId)) {
      findings.problems.push(`Policy ${access} on role ${role} does not name the instance's assistant ${assistantArn}. ${SAVE_AGAIN}`);
    }
    const { assistant } = await wisdom.send(new GetAssistantCommand({ assistantId }));
    const key = assistant?.serverSideEncryptionConfiguration?.kmsKeyId;
    if (!key) continue;
    if (encryptionPolicy === undefined) {
      findings.problems.push(`Assistant ${assistantArn} is encrypted with ${key}, but role ${role} has no policy ${encryption}, so bots built in the Connect admin website cannot use it. ${SAVE_AGAIN}`);
    } else if (!encryptionPolicy.includes(key.split('/').pop())) {
      findings.problems.push(`Policy ${encryption} on role ${role} does not name the assistant's key ${key}. ${SAVE_AGAIN}`);
    }
  }
}

async function checkStreaming({ instanceId, account, instanceArn }, findings) {
  const bots = await collect(paginateListBots({ client: connect }, { InstanceId: instanceId, LexVersion: 'V2' }), 'LexBots');
  for (const aliasArn of bots.map(bot => bot.LexV2Bot?.AliasArn).filter(Boolean)) {
    let policy;
    try {
      policy = (await lex.send(new DescribeResourcePolicyCommand({ resourceArn: aliasArn }))).policy;
    } catch (error) {
      if (error.name !== 'ResourceNotFoundException') throw error;
      // Lex gives the same error for an alias with no policy and for an alias that is gone.
      const [, botId, botAliasId] = aliasArn.split('/');
      try {
        await lex.send(new DescribeBotAliasCommand({ botId, botAliasId }));
      } catch (missing) {
        if (missing.name !== 'ResourceNotFoundException') throw missing;
        findings.notes.push(`Bot alias ${aliasArn} is associated with the instance but no longer exists.`);
        continue;
      }
    }
    if (policy && allowsStreaming(JSON.parse(policy), instanceArn)) continue;
    findings.problems.push(
      `Message streaming is on, but the resource policy of bot alias ${aliasArn} does not allow ${STREAMING_ACTION}, so AI agents cannot stream chat answers through it. ` +
        `Associate the alias with the instance again, or run: aws lexv2-models create-resource-policy-statement --resource-arn ${aliasArn} --statement-id connect-message-streaming --effect Allow --principal service=connect.amazonaws.com --action ${STREAMING_ACTION} ` +
        `--condition '{"StringEquals":{"AWS:SourceAccount":"${account}"},"ArnEquals":{"AWS:SourceArn":"${instanceArn}"}}'`
    );
  }
}

/** Runs the checks. A check that cannot run is a problem too, so that silence means "checked and fine". */
export async function check(instanceArn, requireBotManagement) {
  const [, , , , account, resource] = instanceArn.split(':');
  const context = { instanceArn, account, instanceId: resource.split('/')[1] };
  const findings = { problems: [], notes: [] };
  const attempt = async (what, run) => {
    try {
      await run();
    } catch (error) {
      findings.problems.push(`Could not check ${what}: ${error.name}: ${error.message}`);
    }
  };

  await attempt('the instance', async () => {
    const attributes = await collect(
      paginateListInstanceAttributes({ client: connect }, { InstanceId: context.instanceId }),
      'Attributes'
    );
    const isOn = type => attributes.find(a => a.AttributeType === type)?.Value === 'true';
    if (isOn('BOT_MANAGEMENT')) {
      await attempt('Lex Bot Management', () => checkBotManagement(context, findings));
    } else if (requireBotManagement) {
      findings.problems.push(`Lex Bot Management is off. ${SAVE_AGAIN}`);
    }
    if (isOn('MESSAGE_STREAMING')) {
      await attempt('message streaming', () => checkStreaming(context, findings));
    }
  });
  return findings;
}

async function respond(event, body) {
  const response = await fetch(event.ResponseURL, {
    method: 'PUT',
    headers: { 'content-type': '' },
    body: JSON.stringify({
      StackId: event.StackId,
      RequestId: event.RequestId,
      LogicalResourceId: event.LogicalResourceId,
      ...body
    })
  });
  if (!response.ok) throw new Error(`CloudFormation did not take the response: ${response.status}`);
}

/** CloudFormation takes 4 KB in all, so cut long text. The log has the rest. */
const cut = (text, max) => (Buffer.byteLength(text) <= max ? text : `${Buffer.from(text).subarray(0, max - 40).toString()}... (the rest is in the function log)`);

export async function handler(event) {
  const PhysicalResourceId = event.PhysicalResourceId ?? `connect-lex-preflight-${event.LogicalResourceId}`;
  if (event.RequestType === 'Delete') {
    await respond(event, { Status: 'SUCCESS', PhysicalResourceId });
    return;
  }
  let result;
  try {
    const { InstanceArn, FailOnProblems, RequireBotManagement } = event.ResourceProperties;
    const { problems, notes } = await check(InstanceArn, RequireBotManagement === 'true');
    console.log(JSON.stringify({ level: problems.length ? 'WARN' : 'INFO', instanceArn: InstanceArn, problems, notes }));
    if (problems.length && FailOnProblems === 'true') {
      result = { Status: 'FAILED', Reason: cut(problems.join('\n'), 2500) };
    } else {
      const text = problems.length ? cut(problems.map((p, i) => `${i + 1}. ${p}`).join(' '), 1000) : 'None';
      result = { Status: 'SUCCESS', Data: { Problems: text, ProblemCount: String(problems.length) } };
    }
  } catch (error) {
    console.error(error);
    result = { Status: 'FAILED', Reason: `${error.name}: ${error.message}` };
  }
  await respond(event, { ...result, PhysicalResourceId });
}
