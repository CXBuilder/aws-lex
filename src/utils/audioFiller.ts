import { Duration } from 'aws-cdk-lib';
import { AudioFillerSettings } from '../AudioFiller';

/**
 * The locale's AudioFillerSettings with CloudFormation's own names, because CfnBot in the
 * lowest aws-cdk-lib this package supports does not have the property.
 */
export function audioFillerToCfn(settings: AudioFillerSettings): Record<string, unknown> {
  return {
    Enabled: true,
    AudioType: settings.sound,
    StartDelayInMilliseconds: millis('startDelay', settings.startDelay, 500, 5000),
    MinimumPlayDurationInMilliseconds: millis(
      'minimumPlayDuration',
      settings.minimumPlayDuration,
      1000,
      5000
    ),
    ResponseDeliveryDelayInMilliseconds: millis(
      'responseDelay',
      settings.responseDelay,
      200,
      1000
    ),
  };
}

function millis(
  name: string,
  value: Duration | undefined,
  min: number,
  max: number
): number | undefined {
  if (value === undefined || value.isUnresolved()) {
    return value?.toMilliseconds();
  }
  const ms = value.toMilliseconds();
  if (ms < min || ms > max) {
    throw new Error(`Audio filler ${name} must be ${min} to ${max} milliseconds, got ${ms}.`);
  }
  return ms;
}
