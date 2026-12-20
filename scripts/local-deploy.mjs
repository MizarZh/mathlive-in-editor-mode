import { randomUUID } from 'node:crypto';
import {
	existsSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = fileURLToPath(new URL('../', import.meta.url));
const config = join(root, '.env.local');
const assets = ['manifest.json', 'styles.css', 'main.js'];

function targetDirectory() {
	const local = existsSync(config) ? parseEnv(readFileSync(config, 'utf8')) : {};
	const target = process.env.OBSIDIAN_PLUGIN_DIR ?? local.OBSIDIAN_PLUGIN_DIR;
	if (!target) return null;
	if (!isAbsolute(target)) throw new Error('OBSIDIAN_PLUGIN_DIR must be an absolute path.');
	const dir = realpathSync(target);
	const { id } = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
	if (
		basename(dir) !== id ||
		basename(dirname(dir)) !== 'plugins' ||
		dir === realpathSync(root) ||
		existsSync(join(dir, '.git')) ||
		JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')).id !== id
	) {
		throw new Error('Expected an existing Obsidian plugin directory for ' + id);
	}
	return dir;
}

function deploy(dir) {
	// Stage every changed file first. Never expose partially written bundles.
	const staged = new Map();
	try {
		for (const name of assets) {
			const file = join(dir, name);
			const bytes = readFileSync(join(root, name));
			if (existsSync(file) && readFileSync(file).equals(bytes)) continue;
			const temp = join(dir, '.' + name + '.' + randomUUID());
			writeFileSync(temp, bytes, { flag: 'wx' });
			staged.set(temp, file);
		}
		const marker = join(dir, '.hotreload');
		if (!existsSync(marker)) writeFileSync(marker, '', { flag: 'wx' });
		for (const [temp, file] of staged) renameSync(temp, file);
		console.log(staged.size ? 'Synced to ' + dir : 'Up to date: ' + dir);
	} finally {
		for (const temp of staged.keys()) rmSync(temp, { force: true });
	}
}

export function localDeploy() {
	return {
		name: 'obsidian-local-deploy',
		setup(build) {
			if (!targetDirectory()) return;
			// Include non-JS assets in esbuild's existing watch cycle.
			build.onResolve({ filter: /main\.ts$/ }, args => {
				if (args.kind !== 'entry-point') return;
				return {
					path: resolve(args.resolveDir, args.path),
					watchFiles: [join(root, 'manifest.json'), join(root, 'styles.css')],
				};
			});
			build.onEnd(result => {
				if (result.errors.length) return;
				const dir = targetDirectory();
				if (dir) deploy(dir);
			});
		},
	};
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const dir = targetDirectory();
	if (!dir) throw new Error('Set OBSIDIAN_PLUGIN_DIR in .env.local first.');
	deploy(dir);
}
