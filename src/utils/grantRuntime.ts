import { Grant, IGrantable } from 'aws-cdk-lib/aws-iam';

/** Lets the grantee talk to a bot through one alias. */
export function grantRuntime(grantee: IGrantable, aliasArn: string): Grant {
  return Grant.addToPrincipal({
    grantee,
    actions: [
      'lex:RecognizeText',
      'lex:RecognizeUtterance',
      'lex:StartConversation',
      'lex:GetSession',
      'lex:PutSession',
      'lex:DeleteSession',
    ],
    resourceArns: [aliasArn],
  });
}
