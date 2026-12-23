import { CfnBot } from 'aws-cdk-lib/aws-lex';
import { subSlotType } from './utils/subSlotType';

export interface SlotTypeValue {
  /**
   * If 'resolutionStrategy' is set to 'TOP_RESOLUTION', this will be the resolved slot value if the slot is successfully filled
   */
  readonly sampleValue: string;
  /**
   * a list of phrases that you want the bot to resolve to the sample value
   */
  readonly synonyms?: string[];
}

export interface SlotTypeProps {
  readonly name: string;
  readonly description?: string;
  readonly values: SlotTypeValue[];
  readonly resolutionStrategy?: 'ORIGINAL_VALUE' | 'TOP_RESOLUTION';
  /**
   * Teach speech recognition the values and synonyms while the bot waits for this slot.
   * Use it for a catalog of names, such as products; not for common words such as "yes" or "one".
   *
   * @default false
   * @see https://docs.aws.amazon.com/lexv2/latest/dg/vocab.html
   */
  readonly useValuesAsCustomVocabulary?: boolean;
}

export interface RegexSlotTypeProps {
  readonly name: string;
  readonly description?: string;
  /**
   * What the value must match, for example `[A-Z]{2}[0-9]{6}`, up to 300 characters.
   * Lex accepts no `.`, `*`, `+` or `{n,}`, and matches values of up to 30 characters.
   *
   * @see https://docs.aws.amazon.com/lexv2/latest/dg/built-in-slot-alphanumeric.html
   */
  readonly pattern: string;
}

export interface CompositeSubSlot {
  readonly name: string;
  /**
   * A built-in type, such as `AMAZON.City`, or a custom type of the same locale.
   * Lex refuses another composite type.
   */
  readonly slotTypeName: string;
}

export interface CompositeSlotTypeProps {
  readonly name: string;
  readonly description?: string;
  /** The parts, 1 to 6. */
  readonly subSlots: CompositeSubSlot[];
}

export class SlotType {
  /**
   * A type for codes such as policy or order numbers: letters and digits that match a pattern.
   * It extends `AMAZON.AlphaNumeric`.
   */
  public static regex(props: RegexSlotTypeProps): SlotType {
    const type = new SlotType({ name: props.name, description: props.description, values: [] });
    type.parentSlotTypeSignature = 'AMAZON.AlphaNumeric';
    type.pattern = props.pattern;
    return type;
  }

  /**
   * A type made of up to 6 parts that a caller can give in one answer, such as city and state.
   * Set how the bot asks for each part with `subSlots` on the `Slot`.
   *
   * Available in en_US, and in locales with limited feature support through generative AI.
   *
   * @see https://docs.aws.amazon.com/lexv2/latest/dg/composite-slots.html
   */
  public static composite(props: CompositeSlotTypeProps): SlotType {
    if (props.subSlots.length < 1 || props.subSlots.length > 6) {
      throw new Error(
        `Composite slot type "${props.name}" has ${props.subSlots.length} sub-slots; Lex allows 1 to 6.`
      );
    }
    const type = new SlotType({ name: props.name, description: props.description, values: [] });
    type.subSlots = props.subSlots;
    return type;
  }

  name: string;
  description?: string;
  values: SlotTypeValue[];
  /**
   * 'ORIGINAL_VALUE' (the default) will resolve to what the caller said, provided it is close to one the provided sample values.
   * 'TOP_RESOLUTION' will always resolve to a sample value, or not at all. Use this if you need to branch on slot values
   */
  resolutionStrategy?: 'ORIGINAL_VALUE' | 'TOP_RESOLUTION';
  useValuesAsCustomVocabulary?: boolean;
  parentSlotTypeSignature?: string;
  pattern?: string;
  subSlots?: CompositeSubSlot[];

  constructor(props: SlotTypeProps) {
    this.name = props.name;
    this.description = props.description;
    this.values = props.values;
    this.resolutionStrategy = props.resolutionStrategy;
    this.useValuesAsCustomVocabulary = props.useValuesAsCustomVocabulary;
  }

  public toCdk(): CfnBot.SlotTypeProperty {
    const special = this.subSlots !== undefined || this.parentSlotTypeSignature !== undefined;
    return {
      name: this.name,
      parentSlotTypeSignature: this.parentSlotTypeSignature,
      slotTypeValues: special
        ? undefined
        : this.values.map((v) => ({
            sampleValue: { value: v.sampleValue },
            synonyms: v.synonyms?.map((s) => ({ value: s })),
          })),
      compositeSlotTypeSetting: this.subSlots && {
        subSlots: this.subSlots.map((s) => ({ name: s.name, ...subSlotType(s.slotTypeName) })),
      },
      valueSelectionSetting: {
        resolutionStrategy: this.subSlots
          ? 'CONCATENATION'
          : (this.resolutionStrategy ?? 'ORIGINAL_VALUE'),
        regexFilter: this.pattern ? { pattern: this.pattern } : undefined,
        advancedRecognitionSetting: this.useValuesAsCustomVocabulary
          ? { audioRecognitionStrategy: 'UseSlotValuesAsCustomVocabulary' }
          : undefined,
      },
      description: this.description ?? '',
    };
  }
}
