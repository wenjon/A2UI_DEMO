import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export type A2uiProperties = Record<string, string>;

export function parseProperties(text: string): A2uiProperties {
  const values: A2uiProperties = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const separator = line.indexOf('=');
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    if (key) values[key] = value;
  }
  return values;
}

function readPropertiesFile(file: string): A2uiProperties {
  try {
    return parseProperties(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

export function loadConfig(): A2uiProperties {
  // Browser bundle (WebView local engine): model calls go through the native
  // bridge, so there is no filesystem to read. Environment shims still work.
  if (typeof window !== 'undefined') return {};
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const configDir = path.join(root, 'config');
  const files = [path.join(configDir, 'a2ui.example.properties')];
  const explicit = (process.env.A2UI_CONFIG_FILE ?? '').trim();
  files.push(explicit ? path.resolve(explicit) : path.join(configDir, 'a2ui.properties'));
  const merged: A2uiProperties = {};
  for (const file of files) Object.assign(merged, readPropertiesFile(file));
  return merged;
}

export function configValue(
  config: A2uiProperties,
  key: string,
  envNames: string[] = [],
  fallback = '',
): string {
  for (const name of envNames) {
    const value = process.env[name];
    if (value !== undefined && value.trim() !== '') return value.trim();
  }
  const value = config[key];
  if (value !== undefined && value.trim() !== '') return value.trim();
  return fallback;
}
