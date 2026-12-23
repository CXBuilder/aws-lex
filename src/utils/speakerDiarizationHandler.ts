/**
 * Lambda handler (Python) that sets speaker diarization on the DRAFT version of Lex bot locales.
 *
 * UpdateBotLocale replaces the whole locale configuration: any setting left out of the request goes
 * back to its default. So the handler reads the locale, changes one field and sends the rest back.
 * It calls the API over signed HTTPS instead of through boto3 methods, because the boto3 in the
 * Lambda runtime can lag behind the API, and it would silently drop settings it does not know.
 *
 * If diarization is all that changes, Lex still reports the locale as Built, and a bot version made
 * from it copies the old build. The API does not tell an old build from a current one, so the
 * handler builds every locale that is Built. CloudFormation builds the others with the version.
 *
 * CloudFormation adds the cfnresponse module only if it finds the exact line "import cfnresponse".
 */
export const SPEAKER_DIARIZATION_HANDLER = `
import json, time, urllib.error, urllib.request
import boto3
import cfnresponse
from botocore.auth import SigV4Auth
from botocore.awsrequest import AWSRequest

# Returned by DescribeBotLocale, but not settings. Everything else is sent back unchanged.
READ_ONLY = {'botId', 'botVersion', 'localeId', 'localeName', 'intentsCount', 'slotTypesCount',
             'botLocaleStatus', 'failureReasons', 'creationDateTime', 'lastUpdatedDateTime',
             'lastBuildSubmittedDateTime', 'botLocaleHistoryEvents', 'recommendedActions'}
STABLE = {'NotBuilt', 'Built', 'Failed'}  # a build also passes through ReadyExpressTesting
ATTEMPTS = 12
FIELD = 'speakerDiarizationSettings'
SESSION = boto3.Session()
ENDPOINT = SESSION.client('lexv2-models').meta.endpoint_url


class NotFound(Exception):
    pass


def call(method, bot_id, locale_id, body=None):
    url = f'{ENDPOINT}/bots/{bot_id}/botversions/DRAFT/botlocales/{locale_id}/'
    data = None if body is None else json.dumps(body).encode()
    for attempt in range(ATTEMPTS):
        request = AWSRequest(method, url, data=data, headers={'Content-Type': 'application/json'})
        SigV4Auth(SESSION.get_credentials(), 'lex', SESSION.region_name).add_auth(request)
        try:
            with urllib.request.urlopen(urllib.request.Request(
                    url, data=data, method=method, headers=dict(request.headers)), timeout=20) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            detail = e.read().decode()
            if e.code == 404:
                raise NotFound(f'{locale_id}: {detail}')
            # 402: too many locales building in the account. 403: a new role can take a few seconds
            # to work. 409, 412: the bot is busy.
            if e.code not in (402, 403, 409, 412, 429) and e.code < 500 or attempt == ATTEMPTS - 1:
                raise RuntimeError(f'{method} {locale_id}: {e.code} {detail}')
            print(f'{method} {locale_id}: {e.code} {detail}, retrying')
            time.sleep(min(2 ** attempt, 15))


def describe(bot_id, locale_id):  # waits for a build or other change to finish
    for _ in range(75):
        locale = call('GET', bot_id, locale_id)
        if locale['botLocaleStatus'] in STABLE:
            return locale
        time.sleep(4)
    raise RuntimeError(f'Locale {locale_id} is still {locale["botLocaleStatus"]}')


def settings_of(locale):
    return {k: v for k, v in locale.items() if k not in READ_ONLY and v is not None}


def set_diarization(bot_id, locale_id, enabled):
    locale = describe(bot_id, locale_id)
    if (locale.get(FIELD) or {}).get('enabled', False) == enabled:  # null after CloudFormation
        return
    wanted = {**settings_of(locale), FIELD: {'enabled': enabled}}
    call('PUT', bot_id, locale_id, wanted)
    actual = settings_of(describe(bot_id, locale_id))
    changed = [k for k in wanted if actual.get(k) != wanted[k]]
    if changed:
        raise RuntimeError(f'Lex did not keep these settings of locale {locale_id}: {changed}')


def exists(bot_id, locale_id):
    try:
        describe(bot_id, locale_id)
        return True
    except NotFound:
        return False


def rebuild(bot_id, locale_ids):
    # Start all builds before waiting for them, because each takes about half a minute.
    building = [i for i in locale_ids if describe(bot_id, i)['botLocaleStatus'] == 'Built']
    for locale_id in building:
        call('POST', bot_id, locale_id)
    for locale_id in building:
        locale = describe(bot_id, locale_id)
        if locale['botLocaleStatus'] != 'Built':
            raise RuntimeError(f'Locale {locale_id} did not build: {locale.get("failureReasons")}')


def handler(event, context):
    props = event['ResourceProperties']
    old = event.get('OldResourceProperties', {})
    bot_id = props['BotId']
    enabled = props.get('EnabledLocales', [])
    disabled = props.get('DisabledLocales', [])
    resource_id = f'{bot_id}-speaker-diarization'
    try:
        if event['RequestType'] == 'Delete':
            for locale_id in enabled:
                try:
                    set_diarization(bot_id, locale_id, False)
                except NotFound:
                    print(f'{locale_id} is already gone')
                except Exception as e:  # a draft setting must not block deleting the stack
                    print(f'Left {locale_id} as it is: {e}')
        else:
            dropped = []
            if old.get('BotId') == bot_id:
                for locale_id in old.get('EnabledLocales', []):
                    if locale_id not in enabled + disabled and exists(bot_id, locale_id):
                        dropped.append(locale_id)
            for locale_id in enabled:
                set_diarization(bot_id, locale_id, True)
            for locale_id in disabled + dropped:
                set_diarization(bot_id, locale_id, False)
            rebuild(bot_id, enabled + disabled + dropped)
        cfnresponse.send(event, context, cfnresponse.SUCCESS, {}, resource_id)
    except Exception as e:
        print(repr(e))
        cfnresponse.send(event, context, cfnresponse.FAILED, {}, resource_id, reason=str(e)[:900])
`;
