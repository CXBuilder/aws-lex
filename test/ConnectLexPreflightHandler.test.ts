import { join } from 'path';
import { buildSync } from 'esbuild';

const instanceId = '11111111-2222-3333-4444-555555555555';
const instanceArn = `arn:aws:connect:us-east-1:123456789012:instance/${instanceId}`;
const assistantArn = 'arn:aws:wisdom:us-east-1:123456789012:assistant/assistant-1';
const keyArn = 'arn:aws:kms:us-east-1:123456789012:key/key-1';
const aliasArn = 'arn:aws:lex:us-east-1:123456789012:bot-alias/BOT/ALIAS';
const access = `AmazonLexV2QinConnectPolicy${instanceId}`;
const encryption = `AmazonLexV2QinConnectKmsCMKPolicy${instanceId}`;

const failure = (name: string) => Object.assign(new Error(name), { name });

/** What the fake account looks like. */
interface Account {
  attributes: Record<string, string>;
  /** Inline policies of the bot management role; undefined when there is no role. */
  policies?: Record<string, string>;
  assistants: string[];
  key?: string;
  /** Actions in the alias policy; undefined for no policy. */
  aliasActions?: string[];
  aliasExists: boolean;
}

const healthy: Account = {
  attributes: { BOT_MANAGEMENT: 'true', MESSAGE_STREAMING: 'true' },
  policies: { [access]: assistantArn, [encryption]: keyArn },
  assistants: [assistantArn],
  key: keyArn,
  aliasActions: ['lex:RecognizeText', 'lex:RecognizeMessageAsync'],
  aliasExists: true,
};

const code = buildSync({
  entryPoints: [join(__dirname, '../src/handlers/connect-lex-preflight/index.mjs')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  external: ['@aws-sdk/*'],
  write: false,
}).outputFiles[0].text;

function load(account: Account): any {
  const replies: Record<string, (input: any) => unknown> = {
    GetRolePolicyCommand: ({ PolicyName }) => ({
      PolicyDocument: encodeURIComponent(account.policies![PolicyName]),
    }),
    GetAssistantCommand: () => ({
      assistant: { serverSideEncryptionConfiguration: { kmsKeyId: account.key } },
    }),
    DescribeResourcePolicyCommand: () => {
      if (!account.aliasActions) throw failure('ResourceNotFoundException');
      return {
        policy: JSON.stringify({
          Statement: [
            {
              Effect: 'Allow',
              Principal: { Service: 'connect.amazonaws.com' },
              Action: account.aliasActions,
              Condition: { ArnEquals: { 'AWS:SourceArn': instanceArn } },
            },
          ],
        }),
      };
    },
    DescribeBotAliasCommand: () => {
      if (!account.aliasExists) throw failure('ResourceNotFoundException');
      return {};
    },
  };
  const pages: Record<string, () => object> = {
    paginateListInstanceAttributes: () => ({
      Attributes: Object.entries(account.attributes).map(([AttributeType, Value]) => ({
        AttributeType,
        Value,
      })),
    }),
    paginateListIntegrationAssociations: () => ({
      IntegrationAssociationSummaryList: account.assistants.map((IntegrationArn) => ({
        IntegrationArn,
      })),
    }),
    paginateListBots: () => ({ LexBots: [{ LexV2Bot: { AliasArn: aliasArn } }] }),
    paginateListRolePolicies: () => {
      if (!account.policies) throw failure('NoSuchEntityException');
      return { PolicyNames: Object.keys(account.policies) };
    },
  };
  const sdk = new Proxy(
    {},
    {
      get: (_target, name: string) => {
        if (name in pages) {
          return async function* () {
            yield pages[name]();
          };
        }
        return class {
          constructor(readonly input: any) {}
          send(command: any) {
            return Promise.resolve().then(() => replies[command.constructor.command](command.input));
          }
          static readonly command = name;
        };
      },
    }
  );
  const module = { exports: {} as any };
  new Function('module', 'exports', 'require', code)(module, module.exports, () => sdk);
  return module.exports;
}

const check = (changes: Partial<Account>, requireBotManagement = false) =>
  load({ ...healthy, ...changes }).check(instanceArn, requireBotManagement);

describe('preflight checks', () => {
  test('a ready instance has no problems', async () => {
    expect(await check({})).toEqual({ problems: [], notes: [] });
  });

  test.each<[string, Partial<Account>, RegExp]>([
    ['the switch is on without the role', { policies: undefined }, /role .* does not exist/],
    ['the access policy is missing', { policies: { [encryption]: keyArn } }, /has no policy AmazonLexV2QinConnectPolicy/],
    [
      'the access policy names an older assistant',
      { policies: { [access]: 'old', [encryption]: keyArn } },
      /does not name the instance's assistant/,
    ],
    ['the key policy is missing', { policies: { [access]: assistantArn } }, /encrypted with .* has no policy/],
    [
      'the key policy names an older key',
      { policies: { [access]: assistantArn, [encryption]: 'old' } },
      /does not name the assistant's key/,
    ],
    ['an alias does not allow streaming', { aliasActions: ['lex:RecognizeText'] }, /does not allow lex:RecognizeMessageAsync/],
    ['an alias has no policy', { aliasActions: undefined }, /create-resource-policy-statement/],
  ])('reports when %s', async (_name, changes, problem) => {
    const { problems } = await check(changes);
    expect(problems).toEqual([expect.stringMatching(problem)]);
  });

  test('an assistant without a customer key needs no key policy', async () => {
    expect(await check({ key: undefined, policies: { [access]: assistantArn } })).toEqual({
      problems: [],
      notes: [],
    });
  });

  test('a deleted alias is a note, not a problem', async () => {
    const result = await check({ aliasActions: undefined, aliasExists: false });
    expect(result).toEqual({ problems: [], notes: [expect.stringMatching(/no longer exists/)] });
  });

  test('switches that are off are not checked, unless required', async () => {
    const off = { attributes: {}, policies: undefined, aliasActions: undefined };
    expect(await check(off)).toEqual({ problems: [], notes: [] });
    expect((await check(off, true)).problems).toEqual([
      expect.stringMatching(/Bot Management is off/),
    ]);
  });
});

describe('CloudFormation responses', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  async function run(event: object, changes: Partial<Account> = {}) {
    jest.spyOn(console, 'log').mockImplementation();
    const sent = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = sent;
    await load({ ...healthy, ...changes }).handler({
      RequestType: 'Create',
      ResponseURL: 'https://example.com',
      LogicalResourceId: 'Preflight',
      ResourceProperties: { InstanceArn: instanceArn, FailOnProblems: 'false' },
      ...event,
    });
    return JSON.parse(sent.mock.calls[0][1].body);
  }

  test('reports none and some problems', async () => {
    expect(await run({})).toMatchObject({
      Status: 'SUCCESS',
      PhysicalResourceId: 'connect-lex-preflight-Preflight',
      Data: { Problems: 'None', ProblemCount: '0' },
    });
    expect(await run({}, { policies: undefined })).toMatchObject({
      Status: 'SUCCESS',
      Data: { ProblemCount: '1' },
    });
  });

  test('fails the deployment only when asked', async () => {
    const ResourceProperties = { InstanceArn: instanceArn, FailOnProblems: 'true' };
    expect(await run({ ResourceProperties }, { policies: undefined })).toMatchObject({
      Status: 'FAILED',
      Reason: expect.stringMatching(/Save/),
    });
  });

  test('stays within the 4 KB CloudFormation takes', async () => {
    const assistants = Array(20).fill(assistantArn);
    for (const FailOnProblems of ['true', 'false']) {
      const ResourceProperties = { InstanceArn: instanceArn, FailOnProblems };
      const body = await run({ ResourceProperties }, { assistants, policies: {} });
      expect(JSON.stringify(body).length).toBeLessThan(4096);
    }
  });

  test('delete does nothing and succeeds', async () => {
    expect(await run({ RequestType: 'Delete', PhysicalResourceId: 'id' })).toMatchObject({
      Status: 'SUCCESS',
      PhysicalResourceId: 'id',
    });
  });
});
