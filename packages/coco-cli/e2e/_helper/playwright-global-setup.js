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
    const cliDir = path.join(rootDir, 'packages/coco-cli');
    removePackageArchives(cliDir, 'cocojs-cli');
    execSync(`pnpm pack`, { stdio: 'inherit', cwd: cliDir });
    const mvcDir = path.join(rootDir, 'packages/coco-mvc');
    removePackageArchives(mvcDir, 'cocojs-mvc');
    execSync(`pnpm pack`, { stdio: 'inherit', cwd: mvcDir });
}

export default setup;
