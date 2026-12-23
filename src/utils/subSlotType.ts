/**
 * A sub-slot names its type in one of two ways. A built-in type goes in slotTypeId: in
 * slotTypeName, Lex accepts it and CloudFormation succeeds, but the locale does not build.
 */
export function subSlotType(slotTypeName: string): {
  slotTypeId?: string;
  slotTypeName?: string;
} {
  return slotTypeName.startsWith('AMAZON.') ? { slotTypeId: slotTypeName } : { slotTypeName };
}
