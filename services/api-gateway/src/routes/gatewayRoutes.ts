import { env } from '../config/env.js';

export interface GatewayRouteRule {
  prefix: string;
  service: 'auth-service' | 'commerce-service' | 'measurement-assistant-service';
  targetUrl: string;
}

export function getGatewayRouteTable(urls = env): GatewayRouteRule[] {
  return [
    { prefix: '/api/v1/auth', service: 'auth-service', targetUrl: urls.AUTH_SERVICE_URL },
    { prefix: '/api/v1/user-settings', service: 'auth-service', targetUrl: urls.AUTH_SERVICE_URL },
    { prefix: '/test-auth.html', service: 'auth-service', targetUrl: urls.AUTH_SERVICE_URL },
    { prefix: '/api/v1/commerce', service: 'commerce-service', targetUrl: urls.COMMERCE_SERVICE_URL },
    { prefix: '/api/v1/admin', service: 'commerce-service', targetUrl: urls.COMMERCE_SERVICE_URL },
    {
      prefix: '/api/v1/measurements',
      service: 'measurement-assistant-service',
      targetUrl: urls.MEASUREMENT_SERVICE_URL,
    },
    {
      prefix: '/api/v1/ai',
      service: 'measurement-assistant-service',
      targetUrl: urls.MEASUREMENT_SERVICE_URL,
    },
  ];
}

export function resolveGatewayTarget(pathname: string, urls = env): GatewayRouteRule | null {
  const routes = getGatewayRouteTable(urls);
  for (const rule of routes) {
    if (pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`)) {
      return rule;
    }
  }
  return null;
}

