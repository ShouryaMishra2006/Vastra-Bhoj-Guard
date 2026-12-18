import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as authorizers from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import * as integrations from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';

export interface ApiBlockProps {
  readonly userPool: cognito.IUserPool;
  readonly userPoolClient: cognito.IUserPoolClient;
  readonly allowedOrigins: readonly string[];
}

export class ApiBlock extends Construct {
  public readonly httpApi: apigwv2.HttpApi;
  public readonly jwtAuthorizer: authorizers.HttpUserPoolAuthorizer;

  constructor(scope: Construct, id: string, props: ApiBlockProps) {
    super(scope, id);

    this.jwtAuthorizer = new authorizers.HttpUserPoolAuthorizer('CognitoJwtAuth', props.userPool, {
      userPoolClients: [props.userPoolClient],
    });

    this.httpApi = new apigwv2.HttpApi(this, 'FogShieldHttpApi', {
      apiName: 'fogshield-http-api',
      corsPreflight: {
        allowOrigins: [...props.allowedOrigins],
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.PUT,
          apigwv2.CorsHttpMethod.PATCH,
          apigwv2.CorsHttpMethod.DELETE,
          apigwv2.CorsHttpMethod.OPTIONS,
        ],
        allowHeaders: ['Authorization', 'Content-Type', 'X-Idempotency-Key'],
        allowCredentials: true,
      },
    });
  }

  public addRoute(
    path: string,
    methods: apigwv2.HttpMethod[],
    fn: lambda.IFunction,
    requireAuth = true,
  ): void {
    const integration = new integrations.HttpLambdaIntegration(
      `Integ-${path.replace(/[^a-zA-Z0-9]/g, '-')}-${methods.join('-')}`,
      fn,
    );
    this.httpApi.addRoutes({
      path,
      methods,
      integration,
      authorizer: requireAuth ? this.jwtAuthorizer : undefined,
    });
  }
}
