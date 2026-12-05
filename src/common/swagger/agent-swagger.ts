import type { OpenAPIObject } from '@nestjs/swagger';

/**
 * Swagger is limited to the endpoints the autonomous seller and hunter agents
 * actually call. Internal and UI routes stay available on the API but are
 * hidden from the public contract.
 *
 * Path parameters are normalized to `{param}` so a route matches regardless of
 * the name Nest gives its parameter (for example `{id}` vs `{bountyId}`).
 */
export const AGENT_OPERATIONS: ReadonlyArray<readonly [string, string]> = [
  ['get', '/integrations/status'],
  ['post', '/sellers'],
  ['post', '/sellers/{param}/canary/start'],
  ['post', '/sellers/{param}/canary/finish'],
  ['post', '/seller/heartbeat'],
  ['get', '/seller/attacks/next'],
  ['post', '/seller/attacks/{param}/complete'],
  ['post', '/gateway/tools/{param}'],
  ['post', '/hunters'],
  ['post', '/bounties'],
  ['get', '/bounties'],
  ['get', '/bounties/{param}'],
  ['post', '/bounties/{param}/withdraw'],
  ['post', '/bounties/{param}/submissions'],
  ['get', '/bounties/{param}/submissions'],
  ['post', '/sellers/{param}/patches'],
  ['get', '/patches/{param}'],
  ['get', '/submissions/{param}'],
];

export function restrictSwaggerToAgentEndpoints(
  document: OpenAPIObject,
  apiPrefix: string,
): void {
  const prefix = `/${apiPrefix.replace(/^\/+|\/+$/g, '')}`;
  const normalizePath = (path: string): string => {
    const withoutPrefix =
      path === prefix
        ? '/'
        : path.startsWith(`${prefix}/`)
          ? path.slice(prefix.length)
          : path;
    return withoutPrefix.replace(/\{[^}]+\}/g, '{param}');
  };
  const allowed = new Set(
    AGENT_OPERATIONS.map(([method, path]) => `${method} ${path}`),
  );

  for (const [path, pathItem] of Object.entries(document.paths)) {
    const operations = pathItem as Record<string, unknown>;
    const normalized = normalizePath(path);

    for (const method of Object.keys(operations)) {
      if (method === 'parameters' || method === '$ref') continue;
      if (!allowed.has(`${method} ${normalized}`)) {
        delete operations[method];
      }
    }

    const remaining = Object.keys(operations).filter(
      (key) => key !== 'parameters' && key !== '$ref',
    );
    if (remaining.length === 0) {
      delete document.paths[path];
    }
  }

  const usedTags = new Set<string>();
  for (const pathItem of Object.values(document.paths)) {
    for (const [method, operation] of Object.entries(pathItem)) {
      if (method === 'parameters' || method === '$ref') continue;
      const tags = (operation as { tags?: string[] }).tags ?? [];
      for (const tag of tags) usedTags.add(tag);
    }
  }
  if (document.tags) {
    document.tags = document.tags.filter((tag) => usedTags.has(tag.name));
  }
}
