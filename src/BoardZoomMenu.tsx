import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { DefaultZoomMenuContent, TldrawUiMenuContextProvider, TldrawUiToolbarButton, useEditor, useValue, type TLUiZoomMenuProps } from 'tldraw'

function zoomLabel(zoom: number) {
	const percentage = zoom * 100
	return `${percentage < 1 ? percentage.toFixed(1) : Math.floor(percentage)}%`
}

export function BoardZoomMenu({ children }: TLUiZoomMenuProps) {
	const editor = useEditor()
	const zoom = useValue('Board zoom', () => editor.getZoomLevel(), [editor])
	const value = zoomLabel(zoom)
	return <DropdownMenu.Root modal={false}>
		<TldrawUiToolbarButton asChild type="icon" aria-label={`Zoom — ${value}`} title={`Zoom — ${value}`} onDoubleClick={() => editor.resetZoom(editor.getViewportScreenCenter(), { animation: { duration: editor.options.animationMediumMs } })}>
			<DropdownMenu.Trigger className="tlui-zoom-menu__button"><span>{value}</span></DropdownMenu.Trigger>
		</TldrawUiToolbarButton>
		<DropdownMenu.Portal container={editor.getContainer()}>
			<DropdownMenu.Content className="tlui-menu" side="top" align="start" sideOffset={8} collisionPadding={4}>
				<TldrawUiMenuContextProvider type="menu" sourceId="zoom-menu">{children ?? <DefaultZoomMenuContent />}</TldrawUiMenuContextProvider>
			</DropdownMenu.Content>
		</DropdownMenu.Portal>
	</DropdownMenu.Root>
}
