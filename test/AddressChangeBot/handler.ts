import { Context, LexV2Event, LexV2Handler, LexV2Result } from 'aws-lambda';

const getInterpretation = (event: LexV2Event) => {
  if (!event.interpretations || event.interpretations.length === 0) {
    throw new Error('No interpretations found');
  }
  return event.interpretations[0];
};

const getSlotValue = (event: LexV2Event, slotName: string) => {
  const interpretation = getInterpretation(event);
  return interpretation.intent.slots[slotName]?.value.interpretedValue;
};

const getIntentName = (event: LexV2Event): string => {
  const interpretation = getInterpretation(event);
  return interpretation.intent.name;
};

const getSlots = (event: LexV2Event) => {
  const interpretation = getInterpretation(event);
  return interpretation.intent.slots;
};

const createResponse = (
  event: LexV2Event,
  state: 'Fulfilled' | 'Failed',
  message: string
): LexV2Result => {
  const sessionAttributes = event.sessionState.sessionAttributes || {};
  const slots = getSlots(event);
  const intentName = getIntentName(event);

  return {
    sessionState: {
      sessionAttributes,
      dialogAction: {
        type: 'Close',
      },
      intent: {
        slots,
        name: intentName,
        state,
      },
    },
    messages: [
      {
        contentType: 'PlainText',
        content: message,
      },
    ],
  };
};

export const handler: LexV2Handler = async (
  event: LexV2Event,
  context?: Context
): Promise<LexV2Result> => {
  if (event.invocationSource !== 'FulfillmentCodeHook') {
    throw new Error(`${event.invocationSource} is not implemented yet`);
  }

  const intentName = getIntentName(event);

  if (intentName !== 'AddressChange') {
    return createResponse(
      event,
      'Failed',
      `Lambda doesnt know how to handle intent: ${intentName}`
    );
  }

  const houseNumber = getSlotValue(event, 'houseNumber');
  const streetName = getSlotValue(event, 'streetName');
  const city = getSlotValue(event, 'city');
  const state = getSlotValue(event, 'state');
  const zipCode = getSlotValue(event, 'zipCode');

  // TODO: Validate address & Update DB?
  console.debug('result', { houseNumber, streetName, city, state, zipCode });
  const isSuccess = await Promise.resolve(true);

  return isSuccess
    ? createResponse(event, 'Fulfilled', 'Success')
    : createResponse(event, 'Failed', 'Validation or DB Update failed');
};
