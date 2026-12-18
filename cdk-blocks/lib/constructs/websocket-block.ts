import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as integrations from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { Construct } from 'constructs';

export interface WebSocketBlockProps {
  readonly connectHandler: lambda.IFunction;
  readonly disconnectHandler: lambda.IFunction;
  readonly defaultHandler: lambda.IFunction;
  readonly stageName?: string;
}

export class WebSocketBlock extends Construct {
  public readonly webSocketApi: apigwv2.WebSocketApi;
  public readonly stage: apigwv2.WebSocketStage;

  constructor(scope: Construct, id: string, props: WebSocketBlockProps) {
    super(scope, id);

    this.webSocketApi = new apigwv2.WebSocketApi(this, 'FogModeWebSocketApi', {
      apiName: 'fogshield-fog-mode-ws',
      connectRouteOptions: {
        integration: new integrations.WebSocketLambdaIntegration('WsConnect', props.connectHandler),
      },
      disconnectRouteOptions: {
        integration: new integrations.WebSocketLambdaIntegration('WsDisconnect', props.disconnectHandler),
      },
      defaultRouteOptions: {
        integration: new integrations.WebSocketLambdaIntegration('WsDefault', props.defaultHandler),
      },
    });

    this.stage = new apigwv2.WebSocketStage(this, 'ProdStage', {
      webSocketApi: this.webSocketApi,
      stageName: props.stageName ?? 'prod',
      autoDeploy: true,
    });
  }
}
