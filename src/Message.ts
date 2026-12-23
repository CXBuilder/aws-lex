import { Duration } from 'aws-cdk-lib';
import { CfnBot } from 'aws-cdk-lib/aws-lex';

/** A button on an image card. */
export interface CardButton {
  /** The label, up to 50 characters. */
  readonly text: string;
  /**
   * What Lex receives when the customer chooses the button, up to 50 characters.
   *
   * @default the label
   */
  readonly value?: string;
}

/** A card with a title, an optional picture and up to 5 buttons, for chat. */
export interface ImageCard {
  readonly title: string;
  readonly subtitle?: string;
  readonly imageUrl?: string;
  readonly buttons?: CardButton[];
}

/**
 * Something the bot says or shows. Give a prompt several messages and Lex sends all of
 * them, in order. Give one message variations and Lex picks one of them each time.
 *
 * @see https://docs.aws.amazon.com/lexv2/latest/APIReference/API_MessageGroup.html
 */
export class Message {
  /** Plain text, spoken on voice and shown on chat. */
  public static text(value: string): Message {
    checkLength('Message.text', value, 1000);
    return new Message({ plainTextMessage: { value } });
  }

  /** SSML, for control over how the text is spoken. Wrap it in `<speak>`. */
  public static ssml(value: string): Message {
    checkLength('Message.ssml', value, 1000);
    return new Message({ ssmlMessage: { value } });
  }

  /** Text in a format of your own, such as JSON that your chat client renders. */
  public static customPayload(value: string): Message {
    checkLength('Message.customPayload', value, 1000);
    return new Message({ customPayload: { value } });
  }

  /** A card with buttons, for chat. */
  public static imageCard(card: ImageCard): Message {
    if ((card.buttons ?? []).length > 5) {
      throw new Error(`Image card "${card.title}" has ${card.buttons?.length} buttons; Lex allows 5.`);
    }
    return new Message({
      imageResponseCard: {
        title: card.title,
        subtitle: card.subtitle,
        imageUrl: card.imageUrl,
        buttons: card.buttons?.map(({ text, value }) => ({ text, value: value ?? text })),
      },
    });
  }

  private constructor(
    private readonly message: CfnBot.MessageProperty,
    private readonly variations: CfnBot.MessageProperty[] = []
  ) {}

  /**
   * The same message with up to 2 other wordings. Lex picks one each time, at random
   * unless the slot sets `messageSelection`. The wordings must be of the same kind: Lex
   * refuses a text variation of an SSML message.
   */
  public withVariations(...variations: Message[]): Message {
    const all = [...this.variations, ...variations.map((v) => v.message)];
    if (all.length > 2) {
      throw new Error(`A message can have 2 variations, got ${all.length}.`);
    }
    const kind = Object.keys(this.message)[0];
    const other = all.map((m) => Object.keys(m)[0]).find((k) => k !== kind);
    if (other) {
      throw new Error(`A ${kind} cannot have a ${other} variation; Lex wants one kind of message.`);
    }
    return new Message(this.message, all);
  }

  public toCdk(): CfnBot.MessageGroupProperty {
    return {
      message: this.message,
      variations: this.variations.length ? this.variations : undefined,
    };
  }
}

/** Which wording of a message Lex uses each time it asks. */
export enum MessageSelection {
  /** Any of the wordings. */
  RANDOM = 'Random',
  /** The message first, then its variations in order on each retry. */
  ORDERED = 'Ordered',
}

/**
 * How the bot listens after a prompt: which input it takes and how long it waits.
 * It applies to the first attempt and to every retry.
 *
 * In an Amazon Connect flow, `x-amz-lex:*` session attributes override these.
 *
 * @see https://docs.aws.amazon.com/lexv2/latest/dg/session-attribs-speech.html
 */
export interface PromptInput {
  /** @default true */
  readonly allowAudio?: boolean;
  /** @default true */
  readonly allowDtmf?: boolean;
  /**
   * How long to wait for the caller to start speaking or pressing keys.
   * @default 4 seconds
   */
  readonly startTimeout?: Duration;
  /**
   * How much silence ends what the caller says.
   * @default 600 milliseconds
   */
  readonly speechEndTimeout?: Duration;
  /**
   * The longest a caller can speak.
   * @default 55 seconds, the most Lex allows
   */
  readonly speechMaxLength?: Duration;
  /**
   * The most keys a caller can press, for example 16 for a card number.
   * @default 1024, the most Lex allows
   */
  readonly dtmfMaxLength?: number;
  /**
   * How long after the last key press the input ends.
   * @default 5 seconds
   */
  readonly dtmfEndTimeout?: Duration;
  /**
   * The key that ends the input.
   * @default '#'
   */
  readonly dtmfEndCharacter?: string;
  /**
   * The key that clears the input.
   * @default '*'
   */
  readonly dtmfDeletionCharacter?: string;
  /**
   * How long to wait for a typed answer before the bot asks again.
   * @default 30 seconds
   */
  readonly textStartTimeout?: Duration;
}

function checkLength(what: string, value: string, max: number): void {
  if (!value.length) {
    throw new Error(`${what} needs a value.`);
  }
  // A token is longer or shorter than the value it stands for.
  if (!value.includes('${Token[') && value.length > max) {
    throw new Error(`${what} is ${value.length} characters; Lex allows ${max}.`);
  }
}
