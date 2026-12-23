import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const key = () => randomBytes(32).toString('hex');
try {
  writeFileSync('.env', [
    'MONGODB_URI=mongodb://127.0.0.1:27017/panoptes_dev',
    'NEXTAUTH_URL=http://localhost:3000',
    'NEXTAUTH_SECRET=' + key(),
    'CREDENTIAL_ENCRYPTION_KEY=' + key(),
    'ALLOW_MOCK_ACCOUNTS=false',
    '',
  ].join('\n'), { flag: 'wx', mode: 0o600 });
  console.log('Created .env for local use. Check for overrides in .env.local and the shell.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.error('Existing .env preserved. Review required values in .env.example.');
  process.exitCode = 1;
}
