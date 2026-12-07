import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const repositoryRoot = path.join(__dirname, '..');

const readBuildCacheKey = (): string => {
  const workflow = readFileSync(path.join(repositoryRoot, '.github/workflows/deploy.yml'), 'utf8');
  const keyLine = workflow.match(/^\s*key:\s*(.+)$/m);
  if (!keyLine) {
    throw new Error('deploy.yml has no cache key');
  }
  return keyLine[1];
};

const readLockfileGlobs = (cacheKey: string): string[] => {
  const lockfileHash = cacheKey.match(/hashFiles\(([^)]*)\)/);
  if (!lockfileHash) {
    throw new Error(`cache key has no hashFiles call: ${cacheKey}`);
  }
  return [...lockfileHash[1].matchAll(/'([^']+)'/g)].map((quoted) => quoted[1]);
};

const isTrackedByGlob = (glob: string): boolean => {
  const trackedFiles = execFileSync('git', ['ls-files', '--', `:(glob)${glob}`], {
    cwd: repositoryRoot,
    encoding: 'utf8',
  });
  return trackedFiles.trim().length > 0;
};

describe('deploy workflow build cache key', () => {
  it('hashes only lockfiles the repository tracks', () => {
    const lockfileGlobs = readLockfileGlobs(readBuildCacheKey());

    const untrackedGlobs = lockfileGlobs.filter((glob) => !isTrackedByGlob(glob));

    expect(lockfileGlobs).not.toHaveLength(0);
    expect(untrackedGlobs).toEqual([]);
  });
});
