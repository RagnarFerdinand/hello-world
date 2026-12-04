/**
 * Startar den lokala proxyn. Körs med:  npm run proxy
 * (läser .env om filen finns; se .env.example).
 */
import { LIMITS } from '../src/core/limits';
import { ConfigError, loadConfig } from './config';
import { createPageFetcher } from './fetcher';
import { createAnthropicBackend } from './llm/anthropic';
import { createProxyServer, type LogEvent } from './server';

/** Proxyn lyssnar alltid och enbart på den egna datorn. */
const HOST = '127.0.0.1';

function write(line: string): void {
  process.stderr.write(`${line}\n`);
}

function logEvent(event: LogEvent): void {
  // Endast tekniska uppgifter: aldrig markerad text, påståenden eller källinnehåll.
  write(JSON.stringify({ time: new Date().toISOString(), ...event }));
}

function main(): void {
  let loaded: ReturnType<typeof loadConfig>;
  try {
    loaded = loadConfig(process.env);
  } catch (error) {
    write(`Konfigurationsfel: ${error instanceof ConfigError ? error.message : 'okänt fel'}`);
    process.exitCode = 1;
    return;
  }
  const { config, warnings } = loaded;
  for (const warning of warnings) write(`Varning: ${warning}`);

  const backend = createAnthropicBackend(
    {
      model: config.model,
      effort: config.effort,
      fallbacks: config.fallbacks,
      maxSearches: config.maxSearches,
      maxClaims: Math.min(8, LIMITS.maxClaims),
      maxUrlsPerClaim: config.maxPagesPerClaim,
    },
    config.requestTimeoutMs,
  );
  const fetcher = createPageFetcher({ timeoutMs: config.fetchTimeoutMs });

  const server = createProxyServer({
    config: {
      allowedOrigins: config.allowedOrigins,
      requestsPerMinute: config.requestsPerMinute,
      requestTimeoutMs: config.requestTimeoutMs,
      pipeline: {
        maxClaims: Math.min(8, LIMITS.maxClaims),
        maxPagesPerClaim: config.maxPagesPerClaim,
        maxPagesTotal: config.maxPagesTotal,
        excerptChars: 6000,
        authorityDomains: config.authorityDomains,
        sourceUrlPolicy: config.sourceUrlPolicy,
      },
    },
    backend,
    fetcher,
    log: logEvent,
  });

  server.on('error', (error: NodeJS.ErrnoException) => {
    write(
      error.code === 'EADDRINUSE'
        ? `Port ${config.port} är upptagen. Ändra PORT i .env.`
        : 'Servern kunde inte startas.',
    );
    process.exitCode = 1;
  });
  server.listen(config.port, HOST, () => {
    write(`Faktakoll-proxyn lyssnar på http://${HOST}:${config.port} (modell: ${config.model}).`);
    write(
      `Tillåtna tillägg: ${config.allowedOrigins.length > 0 ? config.allowedOrigins.join(', ') : 'inga'}`,
    );
  });

  const stop = (): void => {
    server.close();
    server.closeAllConnections();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main();
