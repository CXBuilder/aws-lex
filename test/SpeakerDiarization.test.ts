import { spawnSync } from 'child_process';
import * as cdk from 'aws-cdk-lib';
import { Annotations, Match, Template } from 'aws-cdk-lib/assertions';
import { Bot, Intent, Locale, throttleDeploy } from '../src';
import { SPEAKER_DIARIZATION_HANDLER } from '../src/utils/speakerDiarizationHandler';

const TYPE = 'Custom::LexSpeakerDiarization';

function stack() {
  return new cdk.Stack(new cdk.App(), 'TestStack', {
    env: { region: 'us-east-1', account: '123456789012' },
  });
}

const locale = (localeId: string, speakerDiarization?: boolean, utterance = 'yes') =>
  new Locale({
    localeId,
    voiceId: 'Joanna',
    speakerDiarization,
    intents: [new Intent({ name: 'Yes', utterances: [utterance] })],
  });

function deployed(...locales: Locale[]) {
  const s = stack();
  new Bot(s, 'Bot', { name: 'bot', locales });
  return Template.fromStack(s);
}

describe('speaker diarization', () => {
  test('adds nothing to a bot that does not choose it', () => {
    const template = deployed(locale('en_US'));
    template.resourceCountIs(TYPE, 0);
    template.resourceCountIs('AWS::Lambda::Function', 0);
  });

  test('passes on only the locales that choose it', () => {
    deployed(locale('en_US', true), locale('es_US', false), locale('fr_FR')).hasResourceProperties(TYPE, {
      EnabledLocales: ['en_US'],
      DisabledLocales: ['es_US'],
    });
  });

  test('runs before the bot version is created', () => {
    const template = deployed(locale('en_US', true));
    const [resourceId] = Object.keys(template.findResources(TYPE));
    template.hasResource('AWS::Lex::BotVersion', { DependsOn: Match.arrayWith([resourceId]) });
  });

  test('runs again when anything in the bot changes, because CloudFormation resets the setting', () => {
    const revision = (utterance: string) =>
      Object.values(deployed(locale('en_US', true, utterance)).findResources(TYPE))[0].Properties.Revision;
    expect(revision('yes')).toBe(revision('yes'));
    expect(revision('yes')).not.toBe(revision('yeah'));
  });

  test('the function can change only its own bot', () => {
    deployed(locale('en_US', true)).hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: [
          {
            Action: ['lex:BuildBotLocale', 'lex:DescribeBotLocale', 'lex:UpdateBotLocale'],
            Effect: 'Allow',
            Resource: {
              'Fn::Join': [
                '',
                ['arn:', { Ref: 'AWS::Partition' }, ':lex:us-east-1:123456789012:bot/', { 'Fn::GetAtt': [Match.anyValue(), 'Id'] }],
              ],
            },
          },
        ],
      },
    });
  });

  test('warns that it does nothing with a speech-to-speech model', () => {
    const s = stack();
    const nova = (localeId: string, speakerDiarization: boolean) =>
      new Locale({ localeId, speakerDiarization, speechFoundationModelArn: 'arn:model', intents: [new Intent({ name: 'Yes', utterances: ['yes'] })] });
    new Bot(s, 'Nova', { name: 'nova', locales: [nova('en_US', true)] });
    new Bot(s, 'Off', { name: 'off', locales: [nova('en_US', false), locale('es_US', true)] });
    const text = Match.stringLikeRegexp('no effect with a speech-to-speech model');
    Annotations.fromStack(s).hasWarning('/TestStack/Nova', text);
    Annotations.fromStack(s).hasNoWarning('/TestStack/Off', text);
  });

  test('works with throttleDeploy', () => {
    const s = stack();
    throttleDeploy(
      ['A', 'B', 'C'].map((id) => new Bot(s, id, { name: id, locales: [locale('en_US', true)] })),
      1
    );
    expect(() => Template.fromStack(s)).not.toThrow(); // also fails on circular dependencies
  });
});

/** Runs the Python handler against a fake Lex API that, like Lex, resets what a PUT leaves out. */
function invoke(event: object, locales: Record<string, object>, failures: number[] = [], status = 'NotBuilt') {
  const harness = `
import io, json, sys, types, urllib.error, urllib.request
data = json.load(sys.stdin)
locales, failures, puts, builds, sent = data['locales'], data['failures'], [], [], []
def module(name, **attrs):
    m = types.ModuleType(name); m.__dict__.update(attrs); sys.modules[name] = m
class Session:
    region_name = 'us-east-1'
    def get_credentials(self): return None
    def client(self, name):
        return types.SimpleNamespace(meta=types.SimpleNamespace(endpoint_url='https://lex.test'))
class AWSRequest:
    def __init__(self, method, url, data=None, headers=None): self.headers = headers
class SigV4Auth:
    def __init__(self, *args): pass
    def add_auth(self, request): pass
module('boto3', Session=Session)
module('botocore'); module('botocore.auth', SigV4Auth=SigV4Auth)
module('botocore.awsrequest', AWSRequest=AWSRequest)
module('cfnresponse', SUCCESS='SUCCESS', FAILED='FAILED',
       send=lambda e, c, status, d, physical_id, reason=None: sent.append([status, physical_id, reason]))
building = []
STATUS = {'botLocaleStatus': data['status'], 'intentsCount': 2}
def urlopen(request, timeout=None):
    locale_id = request.full_url.rstrip('/').split('/')[-1]
    code = failures.pop(0) if failures else 404 if locale_id not in locales else None
    if code:
        raise urllib.error.HTTPError(request.full_url, code, 'no', {}, io.BytesIO(b'no'))
    if request.method == 'PUT':
        body = json.loads(request.data); puts.append([locale_id, body]); locales[locale_id] = body
    state = STATUS
    if request.method == 'POST':
        builds.append(locale_id); building.extend(['Building', 'ReadyExpressTesting'])
    elif building:
        if request.method == 'PUT': raise AssertionError('changed a locale during a build')
        state = {**STATUS, 'botLocaleStatus': building.pop(0)}
    return io.BytesIO(json.dumps({'speakerDiarizationSettings': None, 'audioFillerSettings': None, **locales[locale_id], **state, 'localeId': locale_id}).encode())
urllib.request.urlopen = urlopen
import time; time.sleep = lambda s: None
real = sys.stdout; sys.stdout = sys.stderr
exec(data['code'])
handler(data['event'], None)
json.dump({'puts': puts, 'builds': builds, 'locales': locales, 'response': sent}, real)
`;
  const run = spawnSync('python3', ['-c', harness], {
    input: JSON.stringify({ code: SPEAKER_DIARIZATION_HANDLER, event, locales, failures, status }),
    encoding: 'utf8',
  });
  if (run.status !== 0) {
    throw new Error(run.stderr);
  }
  const { puts, builds, locales: after, response } = JSON.parse(run.stdout);
  expect(response).toHaveLength(1);
  return { puts, builds, locales: after, status: response[0][0], physicalId: response[0][1], reason: response[0][2] };
}

describe('speaker diarization handler', () => {
  test('imports cfnresponse on its own line, or CloudFormation does not add the module', () => {
    expect(SPEAKER_DIARIZATION_HANDLER).toMatch(/^import cfnresponse$/m);
  });

  const settings = {
    nluIntentConfidenceThreshold: 0.55,
    description: 'keep me',
    voiceSettings: { voiceId: 'Joanna', engine: 'neural' },
    aSettingFromTheFuture: { x: 1 },
  };
  const on = { speakerDiarizationSettings: { enabled: true } };
  const off = { speakerDiarizationSettings: { enabled: false } };
  const event = (RequestType: string, EnabledLocales: string[], DisabledLocales: string[] = [], old?: object) => ({
    RequestType,
    ResourceProperties: { BotId: 'BOT', EnabledLocales, DisabledLocales },
    OldResourceProperties: old,
  });

  test('turns it on and keeps every other setting, also ones it does not know', () => {
    const r = invoke(event('Create', ['en_US']), { en_US: settings });
    expect(r.puts).toEqual([['en_US', { ...settings, ...on }]]);
    expect(r).toMatchObject({ status: 'SUCCESS', physicalId: 'BOT-speaker-diarization' });
  });

  test('leaves the build to CloudFormation, unless Lex would copy an old build into the version', () => {
    const old = { BotId: 'BOT', EnabledLocales: ['fr_FR'] };
    const e = event('Update', ['en_US'], ['es_US'], old);
    const locales = () => ({ en_US: settings, es_US: settings, fr_FR: { ...settings, ...on } });
    expect(invoke(e, locales(), [], 'NotBuilt').builds).toEqual([]);
    expect(invoke(e, locales(), [], 'Built')).toMatchObject({
      status: 'SUCCESS',
      builds: ['en_US', 'es_US', 'fr_FR'],
    });
  });

  test('changes nothing when the setting is already right', () => {
    const r = invoke(event('Create', ['en_US'], ['es_US']), { en_US: { ...settings, ...on }, es_US: settings });
    expect(r.puts).toEqual([]);
  });

  test('turns it off when a locale says false', () => {
    const r = invoke(event('Update', [], ['en_US']), { en_US: { ...settings, ...on } });
    expect(r.locales.en_US).toEqual({ ...settings, ...off });
  });

  test('turns it off when a locale no longer chooses it, and ignores a removed locale', () => {
    const old = { BotId: 'BOT', EnabledLocales: ['en_US', 'es_US', 'fr_FR'] };
    const r = invoke(event('Update', ['en_US'], [], old), {
      en_US: { ...settings, ...on },
      es_US: { ...settings, ...on },
    });
    expect(r.status).toBe('SUCCESS');
    expect(r.puts).toEqual([['es_US', { ...settings, ...off }]]);
  });

  test('retries while the bot is busy or the new role does not work yet', () => {
    const r = invoke(event('Create', ['en_US']), { en_US: settings }, [403, 409, 429]);
    expect(r.status).toBe('SUCCESS');
    expect(r.puts).toHaveLength(1);
  });

  test('fails the deployment when Lex refuses the change', () => {
    const r = invoke(event('Create', ['en_US']), { en_US: settings }, [400]);
    expect(r.status).toBe('FAILED');
    expect(r.reason).toContain('400');
  });

  test('delete turns it off, and never blocks deleting the stack', () => {
    const r = invoke(event('Delete', ['en_US']), { en_US: { ...settings, ...on } });
    expect(r.locales.en_US).toEqual({ ...settings, ...off });
    expect(invoke(event('Delete', ['en_US']), {}).status).toBe('SUCCESS');
    expect(invoke(event('Delete', ['en_US']), { en_US: settings }, [400]).status).toBe('SUCCESS');
  });
});
