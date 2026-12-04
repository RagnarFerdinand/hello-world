import type { Settings } from '../core/types';
import { MockProvider } from './mock/mock-provider';
import type { FactCheckProvider } from './provider';
import { ProxyProvider } from './proxy-provider';

/** Väljer provider utifrån inställningarna. Nya providers läggs till här. */
export function createProvider(settings: Settings): FactCheckProvider {
  switch (settings.providerMode) {
    case 'proxy':
      return new ProxyProvider(settings.proxyUrl);
    case 'mock':
    default:
      return new MockProvider();
  }
}
