import { Slot } from './Slot';
import { CfnBot } from 'aws-cdk-lib/aws-lex';
import { Message, PromptInput } from './Message';
import { pickMessages, promptToCdk } from './utils/messages';

export interface IntentProps {
  readonly name: string;
  /**
   * What the intent is for. With assisted NLU this is a prompt to the LLM and its
   * main signal for picking the intent, so write it as "Intent to <verb> <object>",
   * for example "Intent to change the mailing address on an account".
   */
  readonly description?: string;
  /**
   * The name callers see or hear when the bot asks a clarifying question
   * (intent disambiguation), for example "Change my address".
   *
   * @default the intent name
   */
  readonly displayName?: string;
  /**
   * Sample utterances for this intent.
   * Optional when parentIntentSignature is provided (built-in intents).
   */
  readonly utterances?: string[];
  /**
   * Built-in intent signature (e.g. 'AMAZON.QInConnectIntent').
   * When set, Lex treats this as a built-in intent.
   */
  readonly parentIntentSignature?: string;
  readonly slots?: Slot[];
  readonly confirmationPrompt?: string;
  readonly confirmationFailurePrompt?: string;
  readonly fulfillmentPrompt?: string;
  readonly fulfillmentFailurePrompt?: string;
  /**
   * Like `confirmationPrompt`, for SSML, image cards, custom payloads or variations.
   */
  readonly confirmationMessages?: Message[];
  /**
   * Like `confirmationFailurePrompt`, for SSML, image cards, custom payloads or variations.
   */
  readonly confirmationFailureMessages?: Message[];
  /**
   * Like `fulfillmentPrompt`, for SSML, image cards, custom payloads or variations.
   */
  readonly fulfillmentMessages?: Message[];
  /**
   * Like `fulfillmentFailurePrompt`, for SSML, image cards, custom payloads or variations.
   */
  readonly fulfillmentFailureMessages?: Message[];
  /**
   * How the bot listens for the answer to the confirmation: keypad input and timeouts.
   *
   * @default the Lex defaults
   */
  readonly confirmationInput?: PromptInput;
  /**
   * ARN of the Amazon Q in Connect assistant.
   * Required when parentIntentSignature is 'AMAZON.QInConnectIntent'.
   */
  readonly qInConnectAssistantArn?: string;
}

export class Intent {
  name: string;
  description?: string;
  displayName?: string;
  utterances?: string[];
  parentIntentSignature?: string;
  /**
   * Slots in priority order
   */
  slots?: Slot[];

  /**
   * If provided, lex will confirm the intent
   */
  confirmationPrompt?: string;

  /**
   * If provided, lex will speak this when confirmation is declined
   */
  confirmationDeclinedPrompt?: string;

  /**
   * If provided, lex will speak this when the intent is fullfilled
   */
  fulfillmentPrompt?: string;

  /**
   * If provided, lex will speak this when the intent fulfillment fails
   */
  fulfillmentFailurePrompt?: string;

  qInConnectAssistantArn?: string;

  confirmationMessages?: Message[];
  confirmationDeclinedMessages?: Message[];
  fulfillmentMessages?: Message[];
  fulfillmentFailureMessages?: Message[];
  confirmationInput?: PromptInput;

  constructor(props: IntentProps) {
    if (!props.parentIntentSignature && !props.utterances?.length) {
      throw new Error(
        `Intent "${props.name}" must define at least one sample utterance ` +
          `(or a parentIntentSignature for built-in intents). Lex will not build a bot with zero utterances on an intent.`
      );
    }

    this.name = props.name;
    this.description = props.description;
    this.displayName = props.displayName;
    this.utterances = props.utterances;
    this.parentIntentSignature = props.parentIntentSignature;
    this.slots = props.slots;
    this.confirmationPrompt = props.confirmationPrompt;
    this.confirmationDeclinedPrompt = props.confirmationFailurePrompt;
    this.fulfillmentPrompt = props.fulfillmentPrompt;
    this.fulfillmentFailurePrompt = props.fulfillmentFailurePrompt;
    this.qInConnectAssistantArn = props.qInConnectAssistantArn;
    this.confirmationMessages = props.confirmationMessages;
    this.confirmationDeclinedMessages = props.confirmationFailureMessages;
    this.fulfillmentMessages = props.fulfillmentMessages;
    this.fulfillmentFailureMessages = props.fulfillmentFailureMessages;
    this.confirmationInput = props.confirmationInput;
  }

  public toCdk(
    dialogCodeHook: boolean,
    fulfillmentCodeHook: boolean
  ): CfnBot.IntentProperty {
    return {
      name: this.name,
      description: this.description,
      displayName: this.displayName,
      dialogCodeHook: { enabled: dialogCodeHook },
      fulfillmentCodeHook: {
        enabled: fulfillmentCodeHook,
        isActive: true,
        postFulfillmentStatusSpecification: this.getPostFulfillmentPrompt(),
      },
      parentIntentSignature: this.parentIntentSignature,
      qInConnectIntentConfiguration: this.qInConnectAssistantArn
        ? { qInConnectAssistantConfiguration: { assistantArn: this.qInConnectAssistantArn } }
        : undefined,
      sampleUtterances: this.utterances?.map((u) => ({
        utterance: u,
      })),
      slotPriorities: this.slots?.map((slot, index) => ({
        slotName: slot.name,
        priority: index + 1,
      })),
      slots: this.slots?.map((slot) => slot.toCdk()),
      intentConfirmationSetting: this.getIntentConfirmationSetting(),
    };
  }

  private getPostFulfillmentPrompt():
    | CfnBot.PostFulfillmentStatusSpecificationProperty
    | undefined {
    const success = this.pick(
      'fulfillmentPrompt',
      this.fulfillmentPrompt,
      'fulfillmentMessages',
      this.fulfillmentMessages
    );
    const failure = this.pick(
      'fulfillmentFailurePrompt',
      this.fulfillmentFailurePrompt,
      'fulfillmentFailureMessages',
      this.fulfillmentFailureMessages
    );
    if (!success && !failure) {
      return undefined;
    }
    return {
      successResponse: success && { messageGroupsList: success, allowInterrupt: true },
      failureResponse: failure && { messageGroupsList: failure, allowInterrupt: true },
    };
  }

  private getIntentConfirmationSetting():
    | CfnBot.IntentConfirmationSettingProperty
    | undefined {
    const prompt = this.pick(
      'confirmationPrompt',
      this.confirmationPrompt,
      'confirmationMessages',
      this.confirmationMessages
    );
    const declined = this.pick(
      'confirmationFailurePrompt',
      this.confirmationDeclinedPrompt,
      'confirmationFailureMessages',
      this.confirmationDeclinedMessages
    );
    if (!prompt && !declined) {
      return undefined;
    }
    return {
      promptSpecification:
        prompt &&
        promptToCdk(prompt, {
          allowInterrupt: true,
          maxRetries: 3,
          input: this.confirmationInput,
        }),
      declinationResponse: declined && {
        messageGroupsList: declined,
        allowInterrupt: true,
      },
    } as CfnBot.IntentConfirmationSettingProperty;
  }

  private pick(
    textName: string,
    text: string | undefined,
    messagesName: string,
    messages: Message[] | undefined
  ): CfnBot.MessageGroupProperty[] | undefined {
    return pickMessages(`Intent "${this.name}"`, textName, text, messagesName, messages);
  }
}
