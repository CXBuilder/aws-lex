import { CfnBot } from 'aws-cdk-lib/aws-lex';
import { Message, MessageSelection, PromptInput } from './Message';
import { pickMessages, promptToCdk } from './utils/messages';
import { subSlotType } from './utils/subSlotType';

export interface SlotProps {
  readonly name: string;
  readonly slotTypeName: string;
  readonly description?: string;
  /**
   * What the bot says to ask for the value, as plain text. Lex sends all of them, in order.
   * For SSML, cards or variations, use `messages`.
   *
   * @default none; a required slot needs this or `messages`, except in Dialog Manager mode
   */
  readonly elicitationMessages?: string[];
  /**
   * What the bot says to ask for the value. Use it instead of `elicitationMessages`
   * for SSML, image cards, custom payloads or variations.
   */
  readonly messages?: Message[];
  /**
   * Whether retries use a message's variations in order or at random.
   *
   * @default the Lex default (random)
   */
  readonly messageSelection?: MessageSelection;
  /**
   * How the bot listens for the answer: keypad input, timeouts and lengths.
   *
   * @default the Lex defaults
   */
  readonly input?: PromptInput;
  readonly allowInterrupt?: boolean;
  readonly maxRetries?: number;
  readonly required?: boolean;
  /**
   * Hide the value in conversation logs: Lex writes the slot name instead.
   * Use it for card numbers, dates of birth and other personal data. Lambda functions and
   * the API response still get the value, and audio logs still contain it.
   *
   * @default false
   */
  readonly obfuscate?: boolean;
  /**
   * Values to use when the caller gives none, tried in order, up to 10. A default fills the slot,
   * so the bot does not ask for it. Use `[name]` for a session attribute, `<name>` for a
   * request attribute, `#context.slot` for a context, or a fixed value.
   *
   * @see https://docs.aws.amazon.com/lexv2/latest/dg/context-mgmt-default.html
   */
  readonly defaultValues?: string[];
  /**
   * The parts of a composite slot, one for each sub-slot of its `SlotType.composite`.
   * Lex ignores a part's `required`, `obfuscate` and `description`; set those on this slot.
   */
  readonly subSlots?: Slot[];
  /**
   * Which parts fill a composite slot, for example `city AND state OR zipCode`.
   *
   * @default the Lex default
   */
  readonly subSlotExpression?: string;
}

export class Slot {
  name: string;

  /**
   * @todo is there a way to restrict to possible values?
   */
  slotTypeName: string;

  description?: string;

  elicitationMessages: string[];

  /**
   * @default true
   */
  allowInterrupt?: boolean;

  /**
   * @default 3
   */
  maxRetries?: number;

  required?: boolean;

  messages?: Message[];
  messageSelection?: MessageSelection;
  input?: PromptInput;
  obfuscate?: boolean;
  defaultValues?: string[];
  subSlots?: Slot[];
  subSlotExpression?: string;

  constructor(props: SlotProps) {
    this.name = props.name;
    this.slotTypeName = props.slotTypeName;
    this.description = props.description;
    this.elicitationMessages = props.elicitationMessages ?? [];
    this.allowInterrupt = props.allowInterrupt;
    this.maxRetries = props.maxRetries;
    this.required = props.required;
    this.messages = props.messages;
    this.messageSelection = props.messageSelection;
    this.input = props.input;
    this.obfuscate = props.obfuscate;
    this.defaultValues = props.defaultValues;
    this.subSlots = props.subSlots;
    this.subSlotExpression = props.subSlotExpression;
  }

  public toCdk(): CfnBot.SlotProperty {
    return {
      name: this.name,
      slotTypeName: this.slotTypeName,
      description: this.description,
      obfuscationSetting: this.obfuscate
        ? { obfuscationSettingType: 'DefaultObfuscation' }
        : undefined,
      subSlotSetting: this.subSlots?.length
        ? {
            expression: this.subSlotExpression,
            slotSpecifications: Object.fromEntries(
              this.subSlots.map((slot) => [
                slot.name,
                { ...subSlotType(slot.slotTypeName), valueElicitationSetting: slot.elicitation() },
              ])
            ),
          }
        : undefined,
      valueElicitationSetting: {
        slotConstraint: this.required ? 'Required' : 'Optional',
        ...this.elicitation(),
      },
    };
  }

  /** The part of the elicitation settings that slots and sub-slots share. */
  private elicitation(): CfnBot.SubSlotValueElicitationSettingProperty {
    const messages = pickMessages(
      `Slot "${this.name}"`,
      'elicitationMessages',
      this.elicitationMessages,
      'messages',
      this.messages
    );
    return {
      promptSpecification:
        messages &&
        promptToCdk(messages, {
          allowInterrupt: this.allowInterrupt ?? true,
          maxRetries: this.maxRetries ?? 3,
          selection: this.messageSelection,
          input: this.input,
        }),
      defaultValueSpecification: this.defaultValues?.length
        ? { defaultValueList: this.defaultValues.map((defaultValue) => ({ defaultValue })) }
        : undefined,
    };
  }
}
