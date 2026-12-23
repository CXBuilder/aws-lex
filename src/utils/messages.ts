import { CfnBot } from 'aws-cdk-lib/aws-lex';
import { Message, MessageSelection, PromptInput } from '../Message';

/**
 * Merges the plain-text form and the Message form of one property.
 * Returns undefined when neither is set.
 */
export function pickMessages(
  owner: string,
  textName: string,
  text: string | string[] | undefined,
  messagesName: string,
  messages: Message[] | undefined
): CfnBot.MessageGroupProperty[] | undefined {
  const texts = text === undefined || text === '' ? [] : [text].flat();
  if (texts.length && messages?.length) {
    throw new Error(`${owner} sets both ${textName} and ${messagesName}. Choose one.`);
  }
  const groups = messages?.length
    ? messages.map((m) => m.toCdk())
    : texts.map((value) => ({ message: { plainTextMessage: { value } } }));
  if (groups.length > 5) {
    throw new Error(`${owner} has ${groups.length} messages in one prompt; Lex allows 5.`);
  }
  return groups.length ? groups : undefined;
}

export function promptToCdk(
  messageGroupsList: CfnBot.MessageGroupProperty[],
  options: {
    allowInterrupt: boolean;
    maxRetries: number;
    selection?: MessageSelection;
    input?: PromptInput;
  }
): CfnBot.PromptSpecificationProperty {
  const { allowInterrupt, maxRetries, selection, input } = options;
  return {
    allowInterrupt,
    maxRetries,
    messageGroupsList,
    messageSelectionStrategy: selection,
    promptAttemptsSpecification: input && attempts(input, allowInterrupt, maxRetries),
  };
}

function attempts(
  input: PromptInput,
  allowInterrupt: boolean,
  maxRetries: number
): Record<string, CfnBot.PromptAttemptSpecificationProperty> {
  const attempt: CfnBot.PromptAttemptSpecificationProperty = {
    allowInterrupt,
    allowedInputTypes: {
      allowAudioInput: input.allowAudio ?? true,
      allowDtmfInput: input.allowDtmf ?? true,
    },
    audioAndDtmfInputSpecification: {
      startTimeoutMs: input.startTimeout?.toMilliseconds() ?? 4000,
      audioSpecification: {
        endTimeoutMs: input.speechEndTimeout?.toMilliseconds() ?? 600,
        maxLengthMs: input.speechMaxLength?.toMilliseconds() ?? 55000,
      },
      dtmfSpecification: {
        maxLength: input.dtmfMaxLength ?? 1024,
        endTimeoutMs: input.dtmfEndTimeout?.toMilliseconds() ?? 5000,
        endCharacter: input.dtmfEndCharacter ?? '#',
        deletionCharacter: input.dtmfDeletionCharacter ?? '*',
      },
    },
    textInputSpecification: {
      startTimeoutMs: input.textStartTimeout?.toMilliseconds() ?? 30000,
    },
  };
  const names = ['Initial', 'Retry1', 'Retry2', 'Retry3', 'Retry4', 'Retry5'];
  return Object.fromEntries(names.slice(0, maxRetries + 1).map((name) => [name, attempt]));
}
