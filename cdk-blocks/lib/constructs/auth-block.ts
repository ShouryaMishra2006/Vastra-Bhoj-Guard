import * as cdk from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import { Construct } from 'constructs';

export interface AuthBlockProps {
  readonly domainPrefix: string;
  readonly callbackUrls: readonly string[];
  readonly logoutUrls: readonly string[];
  readonly googleClientId?: string;
  readonly googleClientSecret?: string;
}

export class AuthBlock extends Construct {
  public readonly userPool: cognito.UserPool;
  public readonly userPoolClient: cognito.UserPoolClient;

  constructor(scope: Construct, id: string, props: AuthBlockProps) {
    super(scope, id);

    // Captures Name, Email, and Password only; 6-digit email OTP verification enabled.
    this.userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: `${cdk.Stack.of(this).stackName}-users`,
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      userVerification: {
        emailSubject: 'FogShield Verification Code (6-digit OTP)',
        emailBody: 'Your FogShield 6-digit verification code is {####}.',
        emailStyle: cognito.VerificationEmailStyle.CODE,
      },
      standardAttributes: {
        fullname: { required: true, mutable: true },
        email: { required: true, mutable: false },
      },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: false,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    this.userPool.addDomain('HostedUiDomain', {
      cognitoDomain: { domainPrefix: props.domainPrefix },
    });

    const supportedProviders: cognito.UserPoolClientIdentityProvider[] = [
      cognito.UserPoolClientIdentityProvider.COGNITO,
    ];

    if (props.googleClientId && props.googleClientSecret) {
      const googleProvider = new cognito.UserPoolIdentityProviderGoogle(this, 'GoogleIdp', {
        userPool: this.userPool,
        clientId: props.googleClientId,
        clientSecretValue: cdk.SecretValue.unsafePlainText(props.googleClientSecret),
        scopes: ['profile', 'email', 'openid'],
        attributeMapping: {
          email: cognito.ProviderAttribute.GOOGLE_EMAIL,
          fullname: cognito.ProviderAttribute.GOOGLE_NAME,
        },
      });
      supportedProviders.push(cognito.UserPoolClientIdentityProvider.GOOGLE);

      this.userPoolClient = new cognito.UserPoolClient(this, 'WebClient', {
        userPool: this.userPool,
        generateSecret: false,
        authFlows: {
          userPassword: true,
          userSrp: true,
        },
        supportedIdentityProviders: supportedProviders,
        oAuth: {
          flows: { authorizationCodeGrant: true },
          scopes: [cognito.OAuthScope.EMAIL, cognito.OAuthScope.OPENID, cognito.OAuthScope.PROFILE],
          callbackUrls: [...props.callbackUrls],
          logoutUrls: [...props.logoutUrls],
        },
      });
      this.userPoolClient.node.addDependency(googleProvider);
    } else {
      this.userPoolClient = new cognito.UserPoolClient(this, 'WebClient', {
        userPool: this.userPool,
        generateSecret: false,
        authFlows: {
          userPassword: true,
          userSrp: true,
        },
        supportedIdentityProviders: supportedProviders,
        oAuth: {
          flows: { authorizationCodeGrant: true },
          scopes: [cognito.OAuthScope.EMAIL, cognito.OAuthScope.OPENID, cognito.OAuthScope.PROFILE],
          callbackUrls: [...props.callbackUrls],
          logoutUrls: [...props.logoutUrls],
        },
      });
    }
  }
}
