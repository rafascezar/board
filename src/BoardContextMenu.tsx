// tldraw's right-click menu, with Board's "Frame selection" on top when the selection can be framed.
import {
	DefaultContextMenu, DefaultContextMenuContent, TldrawUiMenuGroup, TldrawUiMenuItem, useEditor, useValue,
	type TLUiContextMenuProps,
} from 'tldraw'
import { frameSelection, getFrameableSelection } from './boardFrameSelection'

export function BoardContextMenu(props: TLUiContextMenuProps) {
	const editor = useEditor()
	const frameable = useValue('Board context frameable', () => !editor.getIsReadonly() && getFrameableSelection(editor) !== null, [editor])
	return (
		<DefaultContextMenu {...props}>
			{frameable && (
				<TldrawUiMenuGroup id="board-frame">
					<TldrawUiMenuItem id="board-frame-selection" label="Frame selection" kbd="!f" onSelect={() => { frameSelection(editor) }} />
				</TldrawUiMenuGroup>
			)}
			<DefaultContextMenuContent />
		</DefaultContextMenu>
	)
}
