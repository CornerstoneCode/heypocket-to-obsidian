/**
 * Minimal shape shared by Obsidian files and folders.
 * A folder has `children`. A file does not.
 */
export interface VaultTreeNode {
	path: string;
	children?: readonly VaultTreeNode[];
}

/**
 * Every file under a folder node, depth first. The walk never leaves that folder,
 * so a large vault is not scanned for files outside the folder the plugin writes to.
 */
export function collectFilesUnder<T extends VaultTreeNode>(root: T | null | undefined): T[] {
	const files: T[] = [];
	if (!root) return files;
	const stack: VaultTreeNode[] = [root];
	while (stack.length > 0) {
		const node = stack.pop();
		if (!node) continue;
		if (node.children === undefined) {
			files.push(node as T);
			continue;
		}
		for (let index = node.children.length - 1; index >= 0; index -= 1) {
			const child = node.children[index];
			if (child) stack.push(child);
		}
	}
	return files;
}
