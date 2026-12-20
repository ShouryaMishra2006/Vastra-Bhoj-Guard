import * as cdk from 'aws-cdk-lib';
import { VastraBhojGuardStack } from '../lib/stacks/vastra-bhoj-guard-stack';

const app = new cdk.App();

const env: cdk.Environment = {
  account: process.env.CDK_DEFAULT_ACCOUNT || '029465353899',
  region: process.env.CDK_DEFAULT_REGION || process.env.AWS_REGION || 'ap-southeast-1',
};

const allowedOrigins = [
  'http://localhost:3000',
  process.env.AMPLIFY_APP_URL || 'https://main.vastrabhojguard.amplifyapp.com',
];

new VastraBhojGuardStack(app, 'VastraBhojGuardStack', {
  env,
  domainPrefix: process.env.COGNITO_DOMAIN_PREFIX || 'vastra-bhoj-guard',
  allowedOrigins,
  callbackUrls: ['http://localhost:3000/api/auth/oauth/callback'],
  logoutUrls: ['http://localhost:3000/auth'],
  googleClientId: process.env.GOOGLE_CLIENT_ID,
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
  bedrockModelId: process.env.BEDROCK_MODEL_ID || 'apac.amazon.nova-lite-v1:0',
  enableVerifiedPermissions: process.env.ENABLE_AVP !== 'false',
});

app.synth();
