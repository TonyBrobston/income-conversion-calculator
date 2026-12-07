import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const repositoryRoot = path.join(__dirname, '..');

const blockScalarIndicator = /^[|>][+-]?$/;

const readWorkflow = (): string =>
  readFileSync(path.join(repositoryRoot, '.github/workflows/deploy.yml'), 'utf8');

const readBuildCacheKey = (workflow: string): string => {
  const keyLine = workflow.match(/^\s*key:\s*(.+)$/m);
  if (!keyLine) {
    throw new Error('deploy.yml has no cache key');
  }
  return keyLine[1];
};

const readRestoreKeys = (workflow: string): string[] => {
  const restoreKeysSection = workflow.match(/^([ \t]*)restore-keys:(.*)\n((?:\1[ \t]+.*(?:\n|$))*)/m);
  if (!restoreKeysSection) {
    throw new Error('deploy.yml has no cache restore-keys');
  }
  const [, , inlineValue, indentedLines] = restoreKeysSection;
  return [inlineValue, ...indentedLines.split('\n')]
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !blockScalarIndicator.test(line));
};

const readLockfileGlobs = (cacheKey: string): string[] => {
  const lockfileHash = cacheKey.match(/hashFiles\(([^)]*)\)/);
  if (!lockfileHash) {
    throw new Error(`cache key has no hashFiles call: ${cacheKey}`);
  }
  return [...lockfileHash[1].matchAll(/'([^']+)'/g)].map((quoted) => quoted[1]);
};

const hasHashFiles = (cacheKey: string): boolean => cacheKey.includes('hashFiles(');

const isTrackedByGlob = (glob: string): boolean => {
  const trackedFiles = execFileSync('git', ['ls-files', '--', `:(glob)${glob}`], {
    cwd: repositoryRoot,
    encoding: 'utf8',
  });
  return trackedFiles.trim().length > 0;
};

const readUntrackedRestoreKeyLockfileGlobs = (workflow: string): string[] =>
  readRestoreKeys(workflow)
    .filter(hasHashFiles)
    .flatMap(readLockfileGlobs)
    .filter((glob) => !isTrackedByGlob(glob));

const workflowWithRestoreKeys = (restoreKeys: string[]): string =>
  ['      restore-keys: |', ...restoreKeys.map((restoreKey) => `        ${restoreKey}`)].join('\n');

describe('deploy workflow build cache', () => {
  it('key hashes only lockfiles the repository tracks', () => {
    const lockfileGlobs = readLockfileGlobs(readBuildCacheKey(readWorkflow()));

    const untrackedGlobs = lockfileGlobs.filter((glob) => !isTrackedByGlob(glob));

    expect(lockfileGlobs).not.toHaveLength(0);
    expect(untrackedGlobs).toEqual([]);
  });

  it('restore keys hash only lockfiles the repository tracks', () => {
    const workflow = readWorkflow();

    expect(readRestoreKeys(workflow)).not.toHaveLength(0);
    expect(readUntrackedRestoreKeyLockfileGlobs(workflow)).toEqual([]);
  });

  it('restore keys accept a fallback key that hashes no files', () => {
    const workflow = workflowWithRestoreKeys([
      "${{ runner.os }}-nextjs-${{ hashFiles('**/pnpm-lock.yaml') }}-",
      '${{ runner.os }}-nextjs-',
    ]);

    expect(readUntrackedRestoreKeyLockfileGlobs(workflow)).toEqual([]);
  });

  it('restore keys report a lockfile glob the repository does not track', () => {
    const workflow = workflowWithRestoreKeys([
      "${{ runner.os }}-nextjs-${{ hashFiles('**/package-lock.json') }}-",
      '${{ runner.os }}-nextjs-',
    ]);

    expect(readUntrackedRestoreKeyLockfileGlobs(workflow)).toEqual(['**/package-lock.json']);
  });
});
