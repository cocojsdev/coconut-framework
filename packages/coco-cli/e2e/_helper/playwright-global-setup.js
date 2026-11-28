import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function removePackageArchives(dir, packageName) {
    const prefix = `${packageName}-`;
    fs.readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.startsWith(prefix) && entry.name.endsWith('.tgz'))
        .forEach((entry) => fs.rmSync(path.join(dir, entry.name)));
}

function setup() {
    const rootDir = path.join(__dirname, '../../../..');
    execSync(`pnpm run build`, { stdio: 'inherit', cwd: rootDir });
    const packages = [
        ['coco-cli', 'cocojs-cli'],
        ['coco-mvc', 'cocojs-mvc'],
        ['coco-compiler', 'cocojs-compiler'],
        ['coco-bundle-webpack', 'cocojs-bundle-webpack'],
        ['coco-bundle-rollup', 'cocojs-bundle-rollup'],
    ];
    for (const [packageName, archivePrefix] of packages) {
        const packageDir = path.join(rootDir, 'packages', packageName);
        removePackageArchives(packageDir, archivePrefix);
        execSync(`pnpm pack`, { stdio: 'inherit', cwd: packageDir });
    }
}

export default setup;
