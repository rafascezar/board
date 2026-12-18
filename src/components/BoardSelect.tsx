import * as Dropdown from '@radix-ui/react-dropdown-menu'
import { Check, ChevronDown } from 'lucide-react'

export type BoardSelectOption<T extends string | number> = {
	value: T
	label: string
}

export function BoardSelect<T extends string | number>({
	value,
	options,
	onChange,
	ariaLabel,
	className = '',
	contentClassName = '',
	align = 'start',
	sideOffset = 6,
}: {
	value: T
	options: readonly BoardSelectOption<T>[]
	onChange: (value: T) => void
	ariaLabel?: string
	className?: string
	contentClassName?: string
	align?: 'start' | 'center' | 'end'
	sideOffset?: number
}) {
	const current = options.find((option) => String(option.value) === String(value)) ?? options[0]
	return (
		<Dropdown.Root modal={false}>
			<Dropdown.Trigger
				type="button"
				className={`board-select-trigger ${className}`.trim()}
				aria-label={ariaLabel}
			>
				<span>{current?.label ?? String(value)}</span>
				<ChevronDown size={13} aria-hidden="true" />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Content
					className={`board-control-menu board-select-menu ${contentClassName}`.trim()}
					align={align}
					sideOffset={sideOffset}
					collisionPadding={10}
					onPointerDown={(event) => event.stopPropagation()}
				>
					<Dropdown.RadioGroup
						value={String(value)}
						onValueChange={(next) => {
							const match = options.find((option) => String(option.value) === next)
							if (match) onChange(match.value)
						}}
					>
						{options.map((option) => (
							<Dropdown.RadioItem
								key={String(option.value)}
								value={String(option.value)}
								data-current={String(option.value) === String(value)}
							>
								<span>{option.label}</span>
								<Dropdown.ItemIndicator className="board-menu-check">
									<Check size={14} />
								</Dropdown.ItemIndicator>
							</Dropdown.RadioItem>
						))}
					</Dropdown.RadioGroup>
				</Dropdown.Content>
			</Dropdown.Portal>
		</Dropdown.Root>
	)
}
