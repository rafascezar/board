import { useEffect, useState } from 'react'
import * as Dropdown from '@radix-ui/react-dropdown-menu'
import { Check, ChevronDown, ChevronRight, Contrast, Crop, Droplet, FlipHorizontal, FlipVertical, Maximize, Pipette, RotateCw } from 'lucide-react'
import { useValue, type Editor, type TLImageShape } from 'tldraw'
import { applyCropPreset } from './boardPowerTools'

export function BoardImageTools({ editor, images }: { editor: Editor; images: TLImageShape[] }) {
	const [greyscale, setGreyscale] = useState(false)
	const [sample, setSample] = useState('')
	const opacity = useValue('image opacity', () => {
		const value = editor.getSharedOpacity()
		return value.type === 'shared' ? value.value : undefined
	}, [editor])
	const editable = !editor.getIsReadonly() && images.some(image => !editor.isShapeOrAncestorLocked(image))
	const picker = (window as Window & { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper
	useEffect(() => {
		const container = editor.getContainer()
		container.classList.toggle('board-greyscale-preview', greyscale)
		return () => container.classList.remove('board-greyscale-preview')
	}, [editor, greyscale])

	function transform(label: string, action: (items: TLImageShape[]) => void) {
		if (editor.getIsReadonly()) return
		const editable = images.filter(item => !editor.isShapeOrAncestorLocked(item))
		if (!editable.length) return
		editor.markHistoryStoppingPoint(label)
		action(editable)
	}

	return <Dropdown.Root>
		<Dropdown.Trigger className="board-arrange">Image <ChevronDown size={13} /></Dropdown.Trigger>
		<Dropdown.Portal>
			<Dropdown.Content className="board-control-menu board-arrange-menu" sideOffset={10} collisionPadding={10}
				onCloseAutoFocus={event => { event.preventDefault(); editor.focus() }}>
				<Dropdown.Item disabled={editor.getIsReadonly()} onSelect={() => transform('Flip horizontal', items => editor.flipShapes(items, 'horizontal'))}><FlipHorizontal size={15} /> Flip horizontal</Dropdown.Item>
				<Dropdown.Item disabled={editor.getIsReadonly()} onSelect={() => transform('Flip vertical', items => editor.flipShapes(items, 'vertical'))}><FlipVertical size={15} /> Flip vertical</Dropdown.Item>
				<Dropdown.Item disabled={editor.getIsReadonly()} onSelect={() => transform('Rotate 90°', items => editor.rotateShapesBy(items, Math.PI / 2))}><RotateCw size={15} /> Rotate 90°</Dropdown.Item>
				{images.length === 1 && <Dropdown.Item disabled={!images[0].props.assetId} onSelect={() => {
					const image = images[0]
					const asset = image.props.assetId && editor.getAsset(image.props.assetId)
					const bounds = editor.getShapePageBounds(image)
					if (asset?.type === 'image' && bounds && image.props.w > 0) {
						const crop = image.props.crop
						const visibleWidth = crop ? crop.bottomRight.x - crop.topLeft.x : 1
						editor.zoomToBounds(bounds, { targetZoom: asset.props.w * visibleWidth / image.props.w })
					}
				}}><Maximize size={15} /> Actual size</Dropdown.Item>}
				<Dropdown.CheckboxItem checked={greyscale} onCheckedChange={setGreyscale}><Contrast size={15} /> Greyscale preview
					<Dropdown.ItemIndicator className="board-arrange-sub-arrow"><Check size={14} /></Dropdown.ItemIndicator>
				</Dropdown.CheckboxItem>
				<Dropdown.Sub>
					<Dropdown.SubTrigger disabled={!editable}><Droplet size={15} /> Opacity <ChevronRight className="board-arrange-sub-arrow" size={14} /></Dropdown.SubTrigger>
					<Dropdown.Portal><Dropdown.SubContent className="board-control-menu board-arrange-sub" sideOffset={6}>
						<Dropdown.RadioGroup value={opacity?.toString()} onValueChange={value => transform('Image opacity', items => {
							editor.updateShapes(items.map(image => ({ id: image.id, type: image.type, opacity: Number(value) })))
						})}>
							{[1, 0.75, 0.5, 0.25].map(value => <Dropdown.RadioItem key={value} value={String(value)}>
								{value * 100}% <Dropdown.ItemIndicator className="board-arrange-sub-arrow"><Check size={14} /></Dropdown.ItemIndicator>
							</Dropdown.RadioItem>)}
						</Dropdown.RadioGroup>
					</Dropdown.SubContent></Dropdown.Portal>
				</Dropdown.Sub>
				{images.length === 1 && <Dropdown.Item disabled={!editable} onSelect={() => {
					editor.setCroppingShape(images[0].id)
					editor.setCurrentTool('select.crop.idle')
				}}><Crop size={15} /> Freeform crop</Dropdown.Item>}
				<Dropdown.Item disabled={!editable} onSelect={() => applyCropPreset(editor, 'reset', images)}>Reset crop &amp; mask</Dropdown.Item>
				{picker && <Dropdown.Item onSelect={() => {
					void new picker().open().then(({ sRGBHex }) => setSample(sRGBHex), () => {})
				}}><Pipette size={15} /> Pick colour</Dropdown.Item>}
				{sample && <Dropdown.Item onSelect={() => { void navigator.clipboard?.writeText(sample).catch(() => {}) }}>
					<span className="board-image-swatch" style={{ background: sample }} /> Copy {sample}
				</Dropdown.Item>}
			</Dropdown.Content>
		</Dropdown.Portal>
	</Dropdown.Root>
}
