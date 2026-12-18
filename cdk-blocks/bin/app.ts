import * as cdk from 'aws-cdk-lib';
import { CoreInfraStack } from '../lib/stacks/core-infra-stack';
import { IntelligenceStack } from '../lib/stacks/intelligence-stack';
import { RealtimeStack } from '../lib/stacks/realtime-stack';

const app = new cdk.App();

const env: cdk.Environment = {
  account: process.env.CDK_DEFAULT_ACCOUNT || '000000000000',
  region: process.env.CDK_DEFAULT_REGION || 'ap-south-1',
};

const allowedOrigins = ['http://localhost:3000', 'https://main.fogshield.amplifyapp.com'];

const core = new CoreInfraStack(app, 'FogShieldCoreStack', {
  env,
  domainPrefix: process.env.COGNITO_DOMAIN_PREFIX || 'fogshield-travel-concierge',
  allowedOrigins,
  callbackUrls: ['http://localhost:3000/api/auth/oauth/callback'],
  logoutUrls: ['http://localhost:3000/auth'],
  googleClientId: process.env.GOOGLE_CLIENT_ID,
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
});

new IntelligenceStack(app, 'FogShieldIntelligenceStack', {
  env,
  core,
  allowedOrigins,
  bedrockModelId: process.env.BEDROCK_MODEL_ID || 'anthropic.claude-3-5-sonnet-20241022-v2:0',
});

new RealtimeStack(app, 'FogShieldRealtimeStack', {
  env,
  core,
});

app.synth();
