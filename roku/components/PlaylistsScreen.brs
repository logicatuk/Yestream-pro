sub init()
    m.macDisplay = m.top.findNode("macDisplay")
    m.keyDisplay = m.top.findNode("keyDisplay")
    m.qrImage = m.top.findNode("qrImage")
    m.syncButton = m.top.findNode("syncButton")
    m.syncNotice = m.top.findNode("syncNotice")
    m.emptyState = m.top.findNode("emptyState")
    m.playlistList = m.top.findNode("playlistList")

    m.playlistList.observeField("itemSelected","activatePlaylist")
    m.busy = false
    m.syncButton.observeField("buttonSelected", "onSyncSelected")

    m.sync = CreateObject("roSGNode", "DeviceCloudTask")
    m.sync.operation = "sync"
    m.sync.observeField("result", "onSyncResult")
end sub

sub setupIdentity()
    id = loadStoredIdentity()
    m.top.macAddress = id.mac
    m.top.deviceKey = id.key6
    m.macDisplay.text = id.mac
    m.keyDisplay.text = id.key6

    loginUrl = portalLogin(id.mac, id.key6)
    if m.top.portalUrl <> loginUrl
        m.top.portalUrl = loginUrl
        drawPortalQr(m.qrImage, loginUrl, 5)
    end if
end sub

sub onSyncSelected()
    refreshPlaylists()
end sub

sub refreshPlaylists()
    if m.busy then return
    m.busy = true
    m.sync.operation = "sync"
    m.syncNotice.text = "Syncing with Yestream Cloud..."
    id = loadStoredIdentity()
    m.sync.payload = { credential: id.credential }
    m.sync.control = "run"
end sub

sub onSyncResult()
    m.busy = false
    m.sync.payload = {}
    res = m.sync.result

    if res.ok and res.data <> invalid
        m.syncNotice.text = "✓ Playlists synchronized"
        m.top.playlists = res.data.playlists
        m.playlistList.content = buildListContent(res.data.playlists)
        m.emptyState.visible = res.data.playlists.count() = 0
    else if res.saved = true
        m.syncNotice.text = "Saved. Select Sync to refresh the list."
    else if res.code = 401
        m.syncNotice.text = "Device authorization expired. Reopen the app."
    else if m.sync.operation = "add"
        m.syncNotice.text = "Save failed. Check your connection and try again."
    else
        m.syncNotice.text = "Sync failed: check internet or portal"
    end if
end sub

sub openPage()
    setupIdentity()
    cached = loadPlaylistsFromRegistry()
    m.playlistList.content = buildListContent(cached)
    m.emptyState.visible = cached.count() = 0
    m.syncButton.setFocus(true)
    refreshPlaylists()
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "left" and m.playlistList.hasFocus()
        m.syncButton.setFocus(true)
    else if key = "right" and m.syncButton.hasFocus()
        if m.playlistList.content.getChildCount() > 0 then m.playlistList.setFocus(true)
    else if key = "back" or key = "up"
        m.top.getScene().findNode("topNav").callFunc("setFocusToTab", 6)
    else
        return false
    end if
    return true
end function

sub activatePlaylist()
    item = m.playlistList.content.getChild(m.playlistList.itemSelected)
    if item = invalid or item.record.id = invalid then return
    section = CreateObject("roRegistrySection", "yestream_playlists")
    section.write("active_id",item.record.id.toStr())
    section.flush()
    m.syncNotice.text = "Current playlist · " + item.title
end sub
