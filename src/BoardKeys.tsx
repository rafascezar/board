/** Shortcut keys as separate quiet mono chips (Explo_04 `kbd`), e.g. <Keys keys={['⇧', 'P']} />. */
export function Keys({ keys, className = '' }: { keys: string[]; className?: string }) {
	return <span className={`board-keys ${className}`.trim()}>{keys.map((key, index) => <kbd key={`${key}-${index}`}>{key}</kbd>)}</span>
}
