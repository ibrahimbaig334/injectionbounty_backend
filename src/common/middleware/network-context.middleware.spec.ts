import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import { Network } from '../constants/app.constants';
import { NetworkContextMiddleware } from './network-context.middleware';

// Nest packages are ESM-only; Jest runs this suite in CJS mode.
jest.mock('@nestjs/common', () => ({
  BadRequestException: class BadRequestException extends Error {},
  Injectable: () => () => undefined,
}));
jest.mock('@nestjs/config', () => ({
  ConfigService: class ConfigService {},
}));

function createMiddleware(
  enabled: Network[] = [Network.TESTNET, Network.MAINNET],
) {
  const configService = {
    get: (key: string) => {
      if (key === 'app.defaultNetwork') return Network.TESTNET;
      if (key === 'app.enabledNetworks') return enabled;
      return undefined;
    },
  } as unknown as ConfigService;

  return new NetworkContextMiddleware(configService);
}

function createRequest(network?: string): Request {
  return {
    headers: network ? { 'x-network': network } : {},
  } as unknown as Request;
}

describe('NetworkContextMiddleware', () => {
  it('defaults to the configured network when no header is sent', () => {
    const request = createRequest();
    const response = { setHeader: jest.fn() } as unknown as Response;
    const next = jest.fn();

    createMiddleware().use(request, response, next);

    expect(request.network).toBe(Network.TESTNET);
    expect(next).toHaveBeenCalled();
  });

  it('accepts a case-insensitive network header', () => {
    const request = createRequest('mainnet');
    const response = { setHeader: jest.fn() } as unknown as Response;
    const next = jest.fn();

    createMiddleware().use(request, response, next);

    expect(request.network).toBe(Network.MAINNET);
  });

  it('rejects an unknown network', () => {
    const request = createRequest('DEVNET');
    const response = { setHeader: jest.fn() } as unknown as Response;

    expect(() => createMiddleware().use(request, response, jest.fn())).toThrow(
      BadRequestException,
    );
  });

  it('rejects a disabled network', () => {
    const request = createRequest('MAINNET');
    const response = { setHeader: jest.fn() } as unknown as Response;

    expect(() =>
      createMiddleware([Network.TESTNET]).use(request, response, jest.fn()),
    ).toThrow(BadRequestException);
  });
});
