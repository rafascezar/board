import { useEffect, useRef, useState } from 'react'
import { Check, Cloud, Download, ExternalLink, KeyRound, Laptop, LogOut, RotateCcw, ShieldCheck, Smartphone, Sparkles, Trash2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './components/ui/dialog'
import type { LiveSyncStatus } from './liveBoardSync'
import {
	approveDesktopDeviceAuth,
	deletePasskey,
	getCloudAuthStatus,
	getCloudEndpoint,
	isRemoteTokenClient,
	listAuthDevices,
	listCloudTrash,
	loginDesktopWithPassword,
	loginWithPasskey,
	loginWithPassword,
	logoutCloud,
	openExternalUrl,
	permanentlyDeleteCloudTrashBoard,
	pollDesktopDeviceAuth,
	registerPasskey,
	restoreCloudTrashBoard,
	revokeAuthDevice,
	runCloudGarbageCollection,
	saveDeviceToken,
	setCloudEndpoint,
	setupWorkspaceOwner,
	startDesktopDeviceAuth,
	supportsPasskeys,
	type CloudAuthStatus,
	type CloudDevicesResponse,
	type CloudTrashBoard,
} from './workspaceSync'

function defaultDesktopName(): string {
	const ua = navigator.userAgent
	if (/Macintosh|Mac OS X/i.test(ua)) return 'Board Desktop (Mac)'
	if (/Windows/i.test(ua)) return 'Board Desktop (Windows)'
	return 'Board Desktop'
}

export function CloudAuthDialog({
	open,
	onOpenChange,
	cloudReady,
	cloudBusy,
	cloudStatus,
	cloudProgress,
	liveStatus,
	pendingOfflineCount,
	onKeepOffline,
	pairCode,
	onClearPairCode,
	onAuthenticated,
	onSignedOut,
	onSyncNow,
}: {
	open: boolean
	onOpenChange: (open: boolean) => void
	cloudReady: boolean
	cloudBusy: boolean
	cloudStatus: string
	cloudProgress: string
	liveStatus?: LiveSyncStatus
	pendingOfflineCount?: number
	onKeepOffline?: () => void
	pairCode: string | null
	onClearPairCode: () => void
	onAuthenticated: () => void | Promise<void>
	onSignedOut: () => void
	onSyncNow: () => void
}) {
	const remoteClient = isRemoteTokenClient()
	const [endpointDraft, setEndpointDraft] = useState(getCloudEndpoint)
	const [editingEndpoint, setEditingEndpoint] = useState(false)
	const [authStatus, setAuthStatus] = useState<CloudAuthStatus | null>(null)
	const [loadingStatus, setLoadingStatus] = useState(false)
	const [busy, setBusy] = useState(false)
	const [error, setError] = useState('')
	const [notice, setNotice] = useState('')

	// Password & setup form state
	const [password, setPassword] = useState('')
	const [confirmPassword, setConfirmPassword] = useState('')
	const [bootstrapSecret, setBootstrapSecret] = useState('')

	// Desktop browser-pairing state
	const [pairing, setPairing] = useState<{
		endpoint: string
		deviceCode: string
		userCode: string
		verifyUrl: string
		expiresAt: number
	} | null>(null)
	const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)

	// Connected devices, passkeys & 30-day Trash drawer
	const [showDevices, setShowDevices] = useState(false)
	const [devices, setDevices] = useState<CloudDevicesResponse | null>(null)
	const [showTrash, setShowTrash] = useState(false)
	const [trash, setTrash] = useState<CloudTrashBoard[] | null>(null)
	const [passkeyName, setPasskeyName] = useState('')

	const stopPolling = () => {
		if (pollTimerRef.current) {
			clearInterval(pollTimerRef.current)
			pollTimerRef.current = null
		}
	}

	const refreshStatus = async (targetEndpoint = remoteClient ? endpointDraft : '') => {
		setLoadingStatus(true)
		setError('')
		try {
			const status = await getCloudAuthStatus(targetEndpoint)
			setAuthStatus(status)
		} catch (err) {
			setAuthStatus(null)
			if (!remoteClient || cloudReady) {
				setError(err instanceof Error ? err.message : 'Could not reach the Board cloud server.')
			}
		} finally {
			setLoadingStatus(false)
		}
	}

	useEffect(() => {
		if (!open) {
			stopPolling()
			return
		}
		setNotice('')
		setError('')
		setEditingEndpoint(false)
		setEndpointDraft(getCloudEndpoint())
		void refreshStatus(remoteClient ? getCloudEndpoint() : '')
		return () => stopPolling()
	}, [open])

	useEffect(() => {
		if (!open || !cloudReady || !showDevices) return
		void listAuthDevices()
			.then(setDevices)
			.catch((err) => setError(err instanceof Error ? err.message : 'Could not load connected devices.'))
	}, [open, cloudReady, showDevices])

	useEffect(() => {
		if (!open || !cloudReady || !showTrash) return
		void listCloudTrash()
			.then(setTrash)
			.catch((err) => setError(err instanceof Error ? err.message : 'Could not load Trash.'))
	}, [open, cloudReady, showTrash])

	const finishAuth = async (message: string) => {
		setPassword('')
		setConfirmPassword('')
		setBootstrapSecret('')
		setPairing(null)
		stopPolling()
		setNotice(message)
		await onAuthenticated()
		await refreshStatus()
	}

	const handleSetup = async (event: React.FormEvent) => {
		event.preventDefault()
		setError('')
		setNotice('')
		if (password.length < 10) {
			setError('Choose a password with at least 10 characters.')
			return
		}
		if (password !== confirmPassword) {
			setError('Passwords do not match.')
			return
		}
		setBusy(true)
		try {
			await setupWorkspaceOwner(password, bootstrapSecret.trim() || undefined)
			await finishAuth('Workspace configured and signed in.')
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not set up the workspace.')
		} finally {
			setBusy(false)
		}
	}

	const handlePasswordLogin = async (event: React.FormEvent) => {
		event.preventDefault()
		setError('')
		setNotice('')
		if (!password) return
		setBusy(true)
		try {
			await loginWithPassword(password)
			await finishAuth('Signed in to Board Cloud.')
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Sign-in failed.')
		} finally {
			setBusy(false)
		}
	}

	const handlePasskeyLogin = async () => {
		setError('')
		setNotice('')
		setBusy(true)
		try {
			await loginWithPasskey()
			await finishAuth('Signed in with Passkey.')
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Passkey sign-in failed.')
		} finally {
			setBusy(false)
		}
	}

	const handleAddPasskey = async () => {
		setError('')
		setNotice('')
		setBusy(true)
		try {
			const created = await registerPasskey(passkeyName.trim() || undefined)
			setPasskeyName('')
			setNotice(`Added passkey “${created.name}”.`)
			await refreshStatus()
			if (showDevices) setDevices(await listAuthDevices())
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not register passkey.')
		} finally {
			setBusy(false)
		}
	}

	const handleDesktopPasswordLogin = async (event: React.FormEvent) => {
		event.preventDefault()
		setError('')
		setNotice('')
		if (!password) return
		const target = setCloudEndpoint(endpointDraft)
		setEndpointDraft(target)
		setBusy(true)
		try {
			await loginDesktopWithPassword(target, password, defaultDesktopName())
			await finishAuth('Signed in to Board Cloud.')
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Sign-in failed.')
		} finally {
			setBusy(false)
		}
	}

	const handleStartDesktopPairing = async () => {
		setError('')
		setNotice('')
		const target = setCloudEndpoint(endpointDraft)
		setEndpointDraft(target)
		setBusy(true)
		try {
			const started = await startDesktopDeviceAuth(target, defaultDesktopName())
			setPairing({ ...started, endpoint: target })
			await openExternalUrl(started.verifyUrl)

			stopPolling()
			pollTimerRef.current = setInterval(() => {
				void (async () => {
					try {
						const polled = await pollDesktopDeviceAuth(target, started.deviceCode)
						if (polled.status === 'approved') {
							stopPolling()
							await saveDeviceToken(polled.token, target)
							await finishAuth(`Connected ${polled.deviceName} to ${target}.`)
						} else if (polled.status === 'expired') {
							stopPolling()
							setPairing(null)
							setError('Pairing code expired. Start sign-in again.')
						}
					} catch {
						// Keep polling transiently until expired.
					}
				})()
			}, 2000)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not reach the Board cloud server.')
		} finally {
			setBusy(false)
		}
	}

	const handleApprovePairCode = async () => {
		if (!pairCode) return
		setError('')
		setNotice('')
		setBusy(true)
		try {
			const result = await approveDesktopDeviceAuth(pairCode)
			setNotice(`Approved “${result.deviceName}”. You can return to Board Desktop.`)
			onClearPairCode()
			if (showDevices) setDevices(await listAuthDevices())
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not approve the device code.')
		} finally {
			setBusy(false)
		}
	}

	const handleLogout = async () => {
		setError('')
		setNotice('')
		setBusy(true)
		try {
			await logoutCloud()
			setDevices(null)
			setShowDevices(false)
			onSignedOut()
			await refreshStatus()
		} finally {
			setBusy(false)
		}
	}

	const handleRevokeSession = async (sessionId: string) => {
		setError('')
		try {
			await revokeAuthDevice(sessionId)
			setDevices(await listAuthDevices())
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not revoke device.')
		}
	}

	const handleDeletePasskey = async (id: string) => {
		setError('')
		try {
			await deletePasskey(id)
			setDevices(await listAuthDevices())
			await refreshStatus()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not remove passkey.')
		}
	}

	const handleRestoreTrash = async (boardId: string, name: string) => {
		setError('')
		setNotice('')
		setBusy(true)
		try {
			await restoreCloudTrashBoard(boardId)
			setTrash(await listCloudTrash())
			setNotice(`Restored “${name}” from Trash.`)
			onSyncNow()
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not restore board.')
		} finally {
			setBusy(false)
		}
	}

	const handleDeleteTrashForever = async (boardId: string, name: string) => {
		setError('')
		setNotice('')
		setBusy(true)
		try {
			await permanentlyDeleteCloudTrashBoard(boardId)
			setTrash(await listCloudTrash())
			setNotice(`Permanently deleted “${name}”.`)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Could not delete board.')
		} finally {
			setBusy(false)
		}
	}

	const handleRunGc = async () => {
		setError('')
		setNotice('')
		setBusy(true)
		try {
			const res = await runCloudGarbageCollection()
			setTrash(await listCloudTrash())
			setNotice(`Cleanup finished: ${res.expiredBoardsPurged} expired boards, ${res.orphanMediaDeleted} media, ${res.orphanPreviewsDeleted} previews removed.`)
		} catch (err) {
			setError(err instanceof Error ? err.message : 'Storage cleanup failed.')
		} finally {
			setBusy(false)
		}
	}

	const isSignedIn = cloudReady || Boolean(authStatus?.authenticated)
	const canUsePasskeys = supportsPasskeys()

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="x4-dialog is-compact">
				<div className="x4-dlg-hd">
					<DialogTitle>{isSignedIn ? 'Cloud sync' : 'Sign in to Board Cloud'}</DialogTitle>
				</div>
				<DialogDescription className="x4-dlg-sub">
					{isSignedIn
						? 'Boards, settings, and original media sync across your signed-in browsers and desktop apps.'
						: remoteClient
							? 'Sign in with your Passkey in the browser or enter your workspace password below.'
							: authStatus && !authStatus.initialized
								? 'Create your private workspace password to enable cloud sync across all your devices.'
								: 'Sign in with a Passkey or password to sync your boards across devices.'}
				</DialogDescription>

				{pairCode && isSignedIn && (
					<div className="x4-cloud-pair-box">
						<div className="x4-cloud-pair-head">
							<Laptop size={16} />
							<strong>Approve Board Desktop</strong>
						</div>
						<p>Confirm that your desktop app is showing code <code>{pairCode}</code>:</p>
						<div className="x4-cloud-pair-actions">
							<button className="x4-btn is-sm is-primary" type="button" disabled={busy} onClick={() => void handleApprovePairCode()}>
								{busy ? 'Approving…' : 'Approve device'}
							</button>
							<button className="x4-btn is-sm" type="button" disabled={busy} onClick={onClearPairCode}>
								Dismiss
							</button>
						</div>
					</div>
				)}

				{!isSignedIn && remoteClient && (
					<div className="x4-dlg-body">
						{pairing ? (
							<div className="x4-cloud-pair-box">
								<div className="x4-cloud-pair-head">
									<Cloud size={16} />
									<strong>Waiting for browser approval…</strong>
								</div>
								<p>Confirm code <code>{pairing.userCode}</code> in your browser to link this device.</p>
								<div className="x4-cloud-pair-actions">
									<button className="x4-btn is-xs" type="button" onClick={() => void openExternalUrl(pairing.verifyUrl)}>
										<ExternalLink size={13} /> Open browser again
									</button>
									<button className="x4-btn is-xs" type="button" onClick={() => { stopPolling(); setPairing(null) }}>
										Cancel
									</button>
								</div>
							</div>
						) : (
							<>
								<button
									className="x4-btn is-sm is-primary"
									type="button"
									disabled={busy || !endpointDraft.trim()}
									onClick={() => void handleStartDesktopPairing()}
								>
									<KeyRound size={14} />
									{busy ? 'Opening browser…' : 'Continue with Passkey in browser'}
								</button>

								<form className="x4-dlg-fields" onSubmit={(e) => void handleDesktopPasswordLogin(e)}>
									<label className="x4-dlg-label">
										<span>Or sign in with password</span>
										<input
											className="x4-input"
											type="password"
											autoComplete="current-password"
											value={password}
											onChange={(e) => setPassword(e.currentTarget.value)}
											placeholder="Workspace password"
											disabled={busy}
										/>
									</label>
									<button
										className="x4-btn is-sm"
										type="submit"
										disabled={busy || !password || !endpointDraft.trim()}
									>
										{busy ? 'Signing in…' : 'Sign in with password'}
									</button>
								</form>
							</>
						)}

						<div className="x4-cloud-server-foot">
							{editingEndpoint ? (
								<label className="x4-dlg-label">
									<span>Cloud workspace URL</span>
									<input
										className="x4-input"
										type="url"
										value={endpointDraft}
										onChange={(e) => setEndpointDraft(e.currentTarget.value)}
										placeholder="https://board.orafacezar.workers.dev"
										disabled={busy || Boolean(pairing)}
									/>
								</label>
							) : (
								<div className="x4-cloud-actions-row">
									<small className="x4-dlg-note">Workspace: {endpointDraft.replace(/^https?:\/\//, '')}</small>
									<button className="x4-btn is-xs" type="button" disabled={busy || Boolean(pairing)} onClick={() => setEditingEndpoint(true)}>
										Change server
									</button>
								</div>
							)}
						</div>
					</div>
				)}

				{!isSignedIn && !remoteClient && (
					<div className="x4-dlg-body">
						{loadingStatus ? (
							<p className="x4-dlg-note">Checking workspace status…</p>
						) : authStatus && !authStatus.initialized ? (
							<form className="x4-dlg-fields" onSubmit={(e) => void handleSetup(e)}>
								{authStatus.requiresBootstrapSecret && (
									<label className="x4-dlg-label">
										<span>Setup secret</span>
										<input
											className="x4-input"
											type="password"
											autoComplete="off"
											value={bootstrapSecret}
											onChange={(e) => setBootstrapSecret(e.currentTarget.value)}
											placeholder="BOARD_BOOTSTRAP_SECRET"
											required
										/>
									</label>
								)}
								<label className="x4-dlg-label">
									<span>Workspace password (min. 10 characters)</span>
									<input
										className="x4-input"
										type="password"
										autoComplete="new-password"
										value={password}
										onChange={(e) => setPassword(e.currentTarget.value)}
										required
									/>
								</label>
								<label className="x4-dlg-label">
									<span>Confirm password</span>
									<input
										className="x4-input"
										type="password"
										autoComplete="new-password"
										value={confirmPassword}
										onChange={(e) => setConfirmPassword(e.currentTarget.value)}
										required
									/>
								</label>
								<button className="x4-btn is-sm is-primary" type="submit" disabled={busy}>
									{busy ? 'Setting up…' : 'Create workspace'}
								</button>
							</form>
						) : (
							<>
								{canUsePasskeys && (authStatus?.passkeyCount ?? 0) > 0 && (
									<button
										className="x4-btn is-sm is-primary"
										type="button"
										disabled={busy}
										onClick={() => void handlePasskeyLogin()}
									>
										<KeyRound size={14} />
										{busy ? 'Waiting for Passkey…' : 'Sign in with Passkey'}
									</button>
								)}
								<form className="x4-dlg-fields" onSubmit={(e) => void handlePasswordLogin(e)}>
									<label className="x4-dlg-label">
										<span>Workspace password</span>
										<input
											className="x4-input"
											type="password"
											autoComplete="current-password"
											value={password}
											onChange={(e) => setPassword(e.currentTarget.value)}
											placeholder="Enter your password"
											required
										/>
									</label>
									<button
										className={`x4-btn is-sm${!canUsePasskeys || !(authStatus?.passkeyCount) ? ' is-primary' : ''}`}
										type="submit"
										disabled={busy || !password}
									>
										{busy ? 'Signing in…' : 'Sign in with password'}
									</button>
								</form>
							</>
						)}
					</div>
				)}

				{isSignedIn && (
					<div className="x4-dlg-body">
						<div className="x4-cloud-meta">
							<span>
								<ShieldCheck size={14} />
								{authStatus?.session?.deviceName ?? (remoteClient ? 'Board Desktop' : 'Signed in')}
								{liveStatus === 'live' && <small style={{ marginLeft: 'auto', color: 'var(--ds-success, #15803d)' }}>● Live</small>}
							</span>
							{remoteClient && <small>{getCloudEndpoint()}</small>}
						</div>

						{onKeepOffline && (pendingOfflineCount ?? 0) > 0 && (
							<button className="x4-btn is-sm" type="button" disabled={busy || cloudBusy} onClick={onKeepOffline}>
								<Download size={14} /> Keep board offline ({pendingOfflineCount} originals remaining)
							</button>
						)}

						{canUsePasskeys && (
							<div className="x4-cloud-inline">
								<input
									className="x4-input"
									type="text"
									value={passkeyName}
									onChange={(e) => setPasskeyName(e.currentTarget.value)}
									placeholder="Passkey label (e.g. MacBook Touch ID)"
									disabled={busy}
								/>
								<button className="x4-btn is-sm" type="button" disabled={busy} onClick={() => void handleAddPasskey()}>
									<KeyRound size={14} /> Add Passkey
								</button>
							</div>
						)}

						<div className="x4-cloud-actions-row">
							<button
								className="x4-btn is-xs"
								type="button"
								onClick={() => { setShowDevices((openList) => !openList); setShowTrash(false) }}
							>
								{showDevices ? 'Hide devices' : 'Devices & passkeys'}
							</button>
							<button
								className="x4-btn is-xs"
								type="button"
								onClick={() => { setShowTrash((openTrash) => !openTrash); setShowDevices(false) }}
							>
								{showTrash ? 'Hide Trash' : 'Trash (30d)'}
							</button>
							<button className="x4-btn is-xs" type="button" disabled={busy} onClick={() => void handleLogout()}>
								<LogOut size={13} /> Sign out
							</button>
						</div>

						{showTrash && (
							<div className="x4-cloud-list">
								<div className="x4-cloud-actions-row">
									<div className="x4-cloud-list-title">30-day Trash ({trash?.length ?? 0})</div>
									<button className="x4-btn is-xs" type="button" disabled={busy} onClick={() => void handleRunGc()}>
										<Sparkles size={12} /> Clean up R2
									</button>
								</div>
								{!trash || trash.length === 0 ? (
									<small className="x4-dlg-note">Trash is empty.</small>
								) : trash.map((item) => {
									const daysLeft = Math.max(0, Math.ceil((item.expiresAt - Date.now()) / (24 * 60 * 60 * 1000)))
									return (
										<div className="x4-cloud-row" key={item.id}>
											<div className="x4-cloud-row-copy">
												<span>{item.name}</span>
												<small>{daysLeft}d left in Trash</small>
											</div>
											<button
												className="x4-btn is-xs"
												type="button"
												disabled={busy}
												title="Restore board"
												onClick={() => void handleRestoreTrash(item.id, item.name)}
											>
												<RotateCcw size={12} />
											</button>
											<button
												className="x4-btn is-xs"
												type="button"
												disabled={busy}
												title="Delete permanently"
												onClick={() => void handleDeleteTrashForever(item.id, item.name)}
											>
												<Trash2 size={12} />
											</button>
										</div>
									)
								})}
							</div>
						)}

						{showDevices && devices && (
							<div className="x4-cloud-list">
								<div className="x4-cloud-list-title">Connected devices ({devices.sessions.length})</div>
								{devices.sessions.map((item) => (
									<div className="x4-cloud-row" key={item.id}>
										{item.kind === 'device' ? <Laptop size={14} /> : <Smartphone size={14} />}
										<div className="x4-cloud-row-copy">
											<span>{item.deviceName}{item.id === devices.currentSessionId ? ' (this device)' : ''}</span>
											<small>Active {new Date(item.lastSeenAt).toLocaleDateString()}</small>
										</div>
										{item.id !== devices.currentSessionId && (
											<button
												className="x4-btn is-xs"
												type="button"
												title="Revoke device"
												onClick={() => void handleRevokeSession(item.id)}
											>
												<Trash2 size={12} />
											</button>
										)}
									</div>
								))}
								{devices.passkeys.length > 0 && (
									<>
										<div className="x4-cloud-list-title">Passkeys ({devices.passkeys.length})</div>
										{devices.passkeys.map((key) => (
											<div className="x4-cloud-row" key={key.id}>
												<KeyRound size={14} />
												<div className="x4-cloud-row-copy">
													<span>{key.name}</span>
													<small>Added {new Date(key.createdAt).toLocaleDateString()}</small>
												</div>
												<button
													className="x4-btn is-xs"
													type="button"
													title="Remove passkey"
													onClick={() => void handleDeletePasskey(key.id)}
												>
													<Trash2 size={12} />
												</button>
											</div>
										))}
									</>
								)}
							</div>
						)}
					</div>
				)}

				{error && <p className="x4-license-error" role="alert">{error}</p>}
				{notice && <p className="x4-cloud-ok" role="status"><Check size={14} /> {notice}</p>}

				{isSignedIn && (
					<div className="x4-dlg-ft">
						<small className="x4-dlg-note" role="status">
							{cloudBusy
								? cloudProgress || 'Checking the cloud workspace…'
								: <>{cloudStatus === 'Synced' && <i className="x4-dot" />}{cloudStatus || 'Ready to sync'}</>}
						</small>
						<button
							className="x4-btn is-sm is-primary"
							type="button"
							disabled={cloudBusy || !cloudReady}
							onClick={onSyncNow}
						>
							{cloudBusy ? 'Syncing…' : 'Sync now'}
						</button>
					</div>
				)}
			</DialogContent>
		</Dialog>
	)
}
