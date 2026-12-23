import { Duration } from 'aws-cdk-lib';

/** The sounds Lex can play while the caller waits. Preview them in the Lex console. */
export enum AudioFillerSound {
  MELODY_CHIPPER_CHIME = 'MELODY_CHIPPER_CHIME',
  MELODY_CURIOUS_CRAWL = 'MELODY_CURIOUS_CRAWL',
  MELODY_RISING_RIPPLE = 'MELODY_RISING_RIPPLE',
  MELODY_PATIENT_PING = 'MELODY_PATIENT_PING',
  MELODY_PONDERING_PONG = 'MELODY_PONDERING_PONG',
  TYPING_KINETIC_KEYS = 'TYPING_KINETIC_KEYS',
  TYPING_QUIET_QWERTY = 'TYPING_QUIET_QWERTY',
}

/**
 * Sound that covers the pause between the end of what the caller says and the bot's answer.
 *
 * @see https://docs.aws.amazon.com/lexv2/latest/dg/customizing-speech-audio-filler.html
 */
export interface AudioFillerSettings {
  readonly sound: AudioFillerSound;
  /**
   * How long the caller waits in silence before the sound starts, 0.5 to 5 seconds.
   *
   * @default 1 second (the Lex default)
   */
  readonly startDelay?: Duration;
  /**
   * The shortest time the sound plays once it starts, 1 to 5 seconds, even when the
   * answer is ready sooner.
   *
   * @default 3 seconds (the Lex default)
   */
  readonly minimumPlayDuration?: Duration;
  /**
   * Silence between the sound and the answer, 0.2 to 1 second.
   *
   * @default 0.5 seconds (the Lex default)
   */
  readonly responseDelay?: Duration;
}
