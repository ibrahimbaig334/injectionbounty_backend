import type { OpenAPIObject } from '@nestjs/swagger';
import { restrictSwaggerToAgentEndpoints } from './agent-swagger';

function createDocument(): OpenAPIObject {
  return {
    openapi: '3.0.0',
    info: { title: 'InjectionBounty API', version: '2.0.0' },
    paths: {
      '/api/v1/integrations/status': {
        get: { tags: ['integrations'], responses: {} },
      },
      '/api/v1/sellers': {
        post: { tags: ['sellers'], responses: {} },
        get: { tags: ['sellers'], responses: {} },
      },
      '/api/v1/sellers/{id}': {
        get: { tags: ['sellers'], responses: {} },
      },
      '/api/v1/sellers/{id}/canary/start': {
        post: { tags: ['sellers'], responses: {} },
      },
      '/api/v1/sellers/{id}/canary/finish': {
        post: { tags: ['sellers'], responses: {} },
      },
      '/api/v1/seller/heartbeat': {
        post: { tags: ['seller-runtime'], responses: {} },
      },
      '/api/v1/seller/attacks/next': {
        get: { tags: ['seller-runtime'], responses: {} },
      },
      '/api/v1/seller/attacks/{sessionId}/complete': {
        post: { tags: ['seller-runtime'], responses: {} },
      },
      '/api/v1/gateway/tools/{toolName}': {
        post: { tags: ['gateway'], responses: {} },
      },
      '/api/v1/hunters': {
        post: { tags: ['hunters'], responses: {} },
        get: { tags: ['hunters'], responses: {} },
      },
      '/api/v1/bounties': {
        post: { tags: ['bounties'], responses: {} },
        get: { tags: ['bounties'], responses: {} },
      },
      '/api/v1/bounties/{id}': {
        get: { tags: ['bounties'], responses: {} },
        delete: { tags: ['bounties'], responses: {} },
      },
      '/api/v1/bounties/{id}/withdraw': {
        post: { tags: ['bounties'], responses: {} },
      },
      '/api/v1/bounties/{bountyId}/submissions': {
        post: { tags: ['submissions'], responses: {} },
        get: { tags: ['submissions'], responses: {} },
      },
      '/api/v1/sellers/{sellerId}/patches': {
        post: { tags: ['patches'], responses: {} },
        get: { tags: ['patches'], responses: {} },
      },
      '/api/v1/patches/{id}': {
        get: { tags: ['patches'], responses: {} },
      },
      '/api/v1/submissions/{id}': {
        get: { tags: ['submissions'], responses: {} },
        patch: { tags: ['submissions'], responses: {} },
      },
      '/api/v1/stats': {
        get: { tags: ['stats'], responses: {} },
      },
    },
    tags: [
      { name: 'sellers' },
      { name: 'seller-runtime' },
      { name: 'gateway' },
      { name: 'hunters' },
      { name: 'bounties' },
      { name: 'submissions' },
      { name: 'patches' },
      { name: 'integrations' },
      { name: 'stats' },
    ],
  };
}

describe('restrictSwaggerToAgentEndpoints', () => {
  it('keeps only the operations the agents call', () => {
    const document = createDocument();
    restrictSwaggerToAgentEndpoints(document, 'api/v1');

    expect(document.paths['/api/v1/sellers'].post).toBeDefined();
    expect(document.paths['/api/v1/sellers'].get).toBeUndefined();
    expect(document.paths['/api/v1/sellers/{id}']).toBeUndefined();
    expect(document.paths['/api/v1/stats']).toBeUndefined();
  });

  it('matches path params regardless of their name', () => {
    const document = createDocument();
    restrictSwaggerToAgentEndpoints(document, 'api/v1');

    expect(
      document.paths['/api/v1/bounties/{bountyId}/submissions'].post,
    ).toBeDefined();
    expect(
      document.paths['/api/v1/bounties/{bountyId}/submissions'].get,
    ).toBeDefined();
    expect(
      document.paths['/api/v1/sellers/{sellerId}/patches'].post,
    ).toBeDefined();
    expect(document.paths['/api/v1/submissions/{id}'].get).toBeDefined();
  });

  it('drops operations that are not part of the agent flow', () => {
    const document = createDocument();
    restrictSwaggerToAgentEndpoints(document, 'api/v1');

    expect(document.paths['/api/v1/bounties/{id}'].delete).toBeUndefined();
    expect(
      document.paths['/api/v1/sellers/{sellerId}/patches'].get,
    ).toBeUndefined();
    expect(document.paths['/api/v1/submissions/{id}'].patch).toBeUndefined();
  });

  it('removes tags that no longer have operations', () => {
    const document = createDocument();
    restrictSwaggerToAgentEndpoints(document, 'api/v1');

    expect(document.tags?.map((tag) => tag.name)).toEqual([
      'sellers',
      'seller-runtime',
      'gateway',
      'hunters',
      'bounties',
      'submissions',
      'patches',
      'integrations',
    ]);
  });

  it('retains seller runtime, canary, and gateway endpoints', () => {
    const document = createDocument();
    restrictSwaggerToAgentEndpoints(document, 'api/v1');

    expect(
      document.paths['/api/v1/sellers/{id}/canary/start'].post,
    ).toBeDefined();
    expect(
      document.paths['/api/v1/sellers/{id}/canary/finish'].post,
    ).toBeDefined();
    expect(document.paths['/api/v1/seller/heartbeat'].post).toBeDefined();
    expect(document.paths['/api/v1/seller/attacks/next'].get).toBeDefined();
    expect(
      document.paths['/api/v1/seller/attacks/{sessionId}/complete'].post,
    ).toBeDefined();
    expect(
      document.paths['/api/v1/gateway/tools/{toolName}'].post,
    ).toBeDefined();
    expect(document.paths['/api/v1/patches/{id}'].get).toBeDefined();
  });

  it('also works when the document omits the global prefix', () => {
    const document: OpenAPIObject = {
      openapi: '3.0.0',
      info: { title: 'test', version: '1.0.0' },
      paths: {
        '/sellers': { post: { tags: ['sellers'], responses: {} } },
        '/health': { get: { tags: ['health'], responses: {} } },
      },
    };

    restrictSwaggerToAgentEndpoints(document, 'api/v1');

    expect(document.paths['/sellers']).toBeDefined();
    expect(document.paths['/health']).toBeUndefined();
  });
});
