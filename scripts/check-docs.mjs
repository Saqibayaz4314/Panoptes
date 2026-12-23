import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const files = [
  ...readdirSync('.').filter(name => name.endsWith('.md')),
  ...readdirSync('docs', { recursive: true }).filter(name => name.endsWith('.md')).map(name => 'docs/' + name),
  'packages/cli/README.md', 'packages/cli/CHANGELOG.md', '.github/PULL_REQUEST_TEMPLATE.md',
];
let count = 0;
for (const file of files) {
  const text = readFileSync(file, 'utf8').replace(/^(?:```|~~~)[\s\S]*?^(?:```|~~~).*$/gm, '');
  for (const match of text.matchAll(/\]\(([^)\s]+)\)|(?:src|href)="([^"]+)"/g)) {
    const link = match[1] || match[2];
    if (/^(?:[a-z]+:|#|\/)/i.test(link)) continue;
    const path = resolve(dirname(file), decodeURIComponent(link.split('#')[0]));
    count++;
    if (!existsSync(path)) {
      console.error(file, link);
      process.exitCode = 1;
    }
  }
}
console.log('Checked', count, 'relative paths across', files.length, 'documents.');
