sub init()
    m.topNav = m.top.findNode("topNav")
    m.homeScreen = m.top.findNode("homeScreen")
    m.liveTvScreen = m.top.findNode("liveTvScreen")
    m.movieScreen = m.top.findNode("movieScreen")
    m.seriesScreen = m.top.findNode("seriesScreen")
    m.favoritesScreen = m.top.findNode("favoritesScreen")
    m.historyScreen = m.top.findNode("historyScreen")
    m.epgScreen = m.top.findNode("epgScreen")
    m.playlistsScreen = m.top.findNode("playlistsScreen")
    m.settingsScreen = m.top.findNode("settingsScreen")
    m.expiryLockScreen = m.top.findNode("expiryLockScreen")

    m.topNav.observeField("activeTabIndex", "onTabChanged")
    m.homeScreen.observeField("selectedAction", "onHomeAction")
    m.expiryLockScreen.observeField("selectedAction", "onExpiryAction")
    m.expiryLockScreen.observeField("recoveryPayload", "onRecoverySubmit")

    ' Observe back events from sub-screens
    m.epgScreen.observeField("onBack", "onSubScreenBack")
    m.settingsScreen.observeField("onBack", "onSubScreenBack")
    m.settingsScreen.observeField("selectedSettingAction", "onSettingAction")

    m.playlistsLocked = true
    m.registration = CreateObject("roSGNode", "DeviceCloudTask")
    m.registration.operation = "register"
    m.registration.observeField("result", "onRegistration")

    m.recoveryTask = CreateObject("roSGNode", "DeviceCloudTask")
    m.recoveryTask.operation = "recover"
    m.recoveryTask.observeField("result", "onRecoveryResult")

    m.ownerLockTask = CreateObject("roSGNode", "DeviceCloudTask")
    m.ownerLockTask.operation = "ownerLock"
    m.ownerLockTask.observeField("result", "onOwnerLockResult")

    initializeDevice()
end sub

sub initializeDevice()
    m.topNav.visible = false
    m.top.findNode("screensContainer").visible = false
    m.playlistsLocked = true
    m.expiryLockScreen.mode = "loading"
    m.expiryLockScreen.visible = true
    m.expiryLockScreen.setFocus(true)

    identity = loadStoredIdentity()
    hasExistingAccount = (identity.credential <> "" or identity.mac <> "")
    osId = deriveRokuHardwareIdentity()
    m.currentOsId = osId

    if not osId.ok and hasExistingAccount
        m.expiryLockScreen.mode = "retry"
        m.expiryLockScreen.recoveryError = osId.error
        m.expiryLockScreen.visible = true
        m.expiryLockScreen.setFocus(true)
        return
    end if

    fp = invalid
    strength = "weak"
    if osId.ok and osId.hardwareFingerprint <> invalid
        fp = osId.hardwareFingerprint
        strength = "strong"
    end if

    m.top.deviceId = fp
    payload = {
        hardwareFingerprint: fp,
        hwidStrength: strength,
        platform: "Roku",
        model: CreateObject("roDeviceInfo").GetModel(),
        os: "Roku OS",
        appVersion: "0.1.0"
    }

    if identity.credential <> "" then payload.credential = identity.credential
    if not identity.v1Bound and identity.mac <> "" then payload.mac = identity.mac
    m.registration.payload = payload
    m.registration.control = "run"
end sub

sub applyServerIdentity(data as object, regIdentity as object)
    if data.mac <> invalid and data.mac <> "" then regIdentity.mac = data.mac
    if data.key6 <> invalid and data.key6 <> ""
        regIdentity.key6 = data.key6
    else if data.deviceKey <> invalid and data.deviceKey <> ""
        regIdentity.key6 = data.deviceKey
    end if
    if data.credential <> invalid and data.credential <> ""
        regIdentity.credential = data.credential
    end if
    if data.ownerLock <> invalid
        regIdentity.ownerLock = (data.ownerLock = true)
    end if
    regIdentity.v1Bound = true
    saveStoredIdentity(regIdentity)

    m.top.macAddress = regIdentity.mac
    m.top.deviceKey = regIdentity.key6
    m.homeScreen.macAddress = regIdentity.mac
    m.settingsScreen.ownerLockState = regIdentity.ownerLock
end sub

function formatStatusSummary(data as object) as string
    st = ""
    if data.status <> invalid then st = UCase(data.status)
    pl = ""
    if data.plan <> invalid then pl = UCase(data.plan)
    summary = st
    if pl <> "" then summary = summary + " · " + pl
    if data.remainingDays <> invalid and pl <> "FOREVER" and pl <> "LIFETIME"
        summary = summary + " · " + Str(data.remainingDays).Trim() + " days left"
    end if
    return summary
end function

sub onRegistration()
    identity = loadStoredIdentity()
    regRes = m.registration.result
    if regRes = invalid then return

    if regRes.code = 403
        m.playlistsLocked = true
        m.expiryLockScreen.mode = "decommissioned"
        m.expiryLockScreen.visible = true
        m.expiryLockScreen.setFocus(true)
        return
    end if

    if regRes.code = 429
        if identity.credential <> ""
            m.playlistsLocked = false
            m.expiryLockScreen.visible = false
            m.topNav.activeTabIndex = 0
            m.top.findNode("screensContainer").visible = true
            m.homeScreen.macAddress = identity.mac
            m.homeScreen.planText = "TOO MANY RESTORE ATTEMPTS · TRY IN 15M"
            m.homeScreen.callFunc("updateDeviceInfo")
            m.homeScreen.setFocus(true)
        else
            m.expiryLockScreen.mode = "retry"
            m.expiryLockScreen.recoveryError = "Too many restore attempts — wait 15 minutes before retrying."
            m.expiryLockScreen.visible = true
            m.expiryLockScreen.setFocus(true)
        end if
        return
    end if

    if regRes.code = 409
        errCode = ""
        errMsg = ""
        portal = ""
        if type(regRes.data) = "roAssociativeArray"
            if regRes.data.code <> invalid then errCode = regRes.data.code
            if regRes.data.error <> invalid then errMsg = regRes.data.error
            if regRes.data.recoveryPortalUrl <> invalid then portal = regRes.data.recoveryPortalUrl
            if portal = "" and regRes.data.activateUrl <> invalid then portal = regRes.data.activateUrl
        end if

        if errCode = "mac_already_claimed"
            m.playlistsLocked = true
            m.expiryLockScreen.macAddress = identity.mac
            m.expiryLockScreen.portalUrl = portal
            m.expiryLockScreen.recoveryMessage = errMsg
            m.expiryLockScreen.mode = "recovery"
            m.expiryLockScreen.visible = true
            m.expiryLockScreen.setFocus(true)
            return
        end if

        if identity.credential <> ""
            ' Keep active session open on hardware_fingerprint_conflict without mutating identity.
            m.expiryLockScreen.visible = false
            m.topNav.activeTabIndex = 0
            m.top.findNode("screensContainer").visible = true
            m.homeScreen.macAddress = identity.mac
            m.homeScreen.planText = "CONFLICT NOTICE · CHECK PORTAL"
            m.homeScreen.callFunc("updateDeviceInfo")
            m.homeScreen.setFocus(true)
            return
        end if

        m.playlistsLocked = true
        m.expiryLockScreen.portalUrl = portal
        m.expiryLockScreen.recoveryError = errMsg
        m.expiryLockScreen.mode = "conflict"
        m.expiryLockScreen.visible = true
        m.expiryLockScreen.setFocus(true)
        return
    end if

    if regRes.ok and regRes.data <> invalid
        data = regRes.data
        if data.status = "decommissioned"
            m.playlistsLocked = true
            m.expiryLockScreen.mode = "decommissioned"
            m.expiryLockScreen.visible = true
            m.expiryLockScreen.setFocus(true)
            return
        end if
        if data.requiresRecovery = true or data.credential = invalid or data.credential = ""
            m.playlistsLocked = true
            m.expiryLockScreen.manualTransfer = false
            if data.mac <> invalid then m.expiryLockScreen.macAddress = data.mac
            m.expiryLockScreen.statusSummary = formatStatusSummary(data)
            if data.recoveryPortalUrl <> invalid
                m.expiryLockScreen.portalUrl = data.recoveryPortalUrl
            else if data.activateUrl <> invalid
                m.expiryLockScreen.portalUrl = data.activateUrl
            end if
            if data.recoveryMessage <> invalid then m.expiryLockScreen.recoveryMessage = data.recoveryMessage
            m.expiryLockScreen.mode = "recovery"
            m.expiryLockScreen.visible = true
            m.expiryLockScreen.setFocus(true)
            return
        end if

        applyServerIdentity(data, identity)
        m.playlistsLocked = false
        m.expiryLockScreen.manualTransfer = false

        isAllowed = true
        if data.accessAllowed = false then isAllowed = false
        status = ""
        if data.status <> invalid then status = data.status
        if status = "expired" or status = "suspended" then isAllowed = false

        if not isAllowed
            m.expiryLockScreen.macAddress = identity.mac
            m.expiryLockScreen.deviceKey = identity.key6
            m.expiryLockScreen.statusSummary = formatStatusSummary(data)
            if data.activateUrl <> invalid
                m.expiryLockScreen.portalUrl = data.activateUrl
            else if data.portalLoginUrl <> invalid
                m.expiryLockScreen.portalUrl = data.portalLoginUrl
            end if
            m.expiryLockScreen.mode = "expired"
            m.expiryLockScreen.visible = true
            m.expiryLockScreen.setFocus(true)
        else
            m.expiryLockScreen.visible = false
            m.topNav.activeTabIndex = 0
            m.top.findNode("screensContainer").visible = true
            plan = ""
            if data.plan <> invalid then plan = data.plan
            if data.recoveredAuto = true
                m.homeScreen.planText = "Device recognized - your playlists were restored."
            else
                m.homeScreen.planText = UCase(status) + "  " + UCase(plan)
            end if
            m.homeScreen.callFunc("updateDeviceInfo")
            m.homeScreen.setFocus(true)
        end if
        return
    end if

    ' Network error/offline: preserve existing authenticated session if present
    if identity.credential <> ""
        m.playlistsLocked = false
        m.expiryLockScreen.visible = false
        m.topNav.activeTabIndex = 0
        m.top.findNode("screensContainer").visible = true
        m.homeScreen.macAddress = identity.mac
        m.homeScreen.callFunc("updateDeviceInfo")
        m.homeScreen.setFocus(true)
    else
        m.expiryLockScreen.mode = "retry"
        m.expiryLockScreen.recoveryError = "Unable to reach Yestream Cloud. Check connection and retry."
        m.expiryLockScreen.visible = true
        m.expiryLockScreen.setFocus(true)
    end if
end sub

sub onRecoverySubmit()
    req = m.expiryLockScreen.recoveryPayload
    if req = invalid then return
    macVal = normalizeMacInput(req.mac)
    keyVal = req.key6
    if keyVal = invalid then keyVal = ""
    keyVal = keyVal.Trim()

    if macVal = "" or Len(keyVal) <> 6
        m.expiryLockScreen.recoveryError = "Enter a valid MAC address and 6-digit device key."
        return
    end if

    osId = deriveRokuHardwareIdentity()
    fp = invalid
    strength = "weak"
    if osId.ok and osId.hardwareFingerprint <> invalid
        fp = osId.hardwareFingerprint
        strength = "strong"
    end if

    m.recoveryTask.payload = {
        mac: macVal,
        key6: keyVal,
        hardwareFingerprint: fp,
        hwidStrength: strength,
        platform: "Roku",
        model: CreateObject("roDeviceInfo").GetModel(),
        os: "Roku OS",
        appVersion: "0.1.0"
    }
    m.recoveryTask.control = "run"
end sub

sub onRecoveryResult()
    res = m.recoveryTask.result
    if res = invalid then return

    if res.code = 401
        m.expiryLockScreen.recoveryError = "Invalid MAC address or 6-digit device key"
        return
    else if res.code = 429
        m.expiryLockScreen.recoveryCooldown = true
        m.expiryLockScreen.recoveryError = "Too many attempts — wait 10 minutes before retrying"
        return
    else if res.code = 409
        m.expiryLockScreen.mode = "conflict"
        return
    else if not res.ok or res.data = invalid or res.data.credential = invalid
        m.expiryLockScreen.recoveryError = "Unable to unlock device. Check details and retry."
        return
    end if

    identity = loadStoredIdentity()
    applyServerIdentity(res.data, identity)
    m.playlistsLocked = false

    isAllowed = true
    if res.data.accessAllowed = false then isAllowed = false
    if res.data.status = "expired" or res.data.status = "suspended" then isAllowed = false

    if not isAllowed
        m.expiryLockScreen.macAddress = identity.mac
        m.expiryLockScreen.deviceKey = identity.key6
        m.expiryLockScreen.statusSummary = formatStatusSummary(res.data)
        if res.data.activateUrl <> invalid then m.expiryLockScreen.portalUrl = res.data.activateUrl
        m.expiryLockScreen.mode = "expired"
        m.expiryLockScreen.visible = true
        m.expiryLockScreen.setFocus(true)
    else
        m.expiryLockScreen.visible = false
        m.topNav.activeTabIndex = 0
        m.top.findNode("screensContainer").visible = true
        plan = ""
        if res.data.plan <> invalid then plan = res.data.plan
        m.homeScreen.planText = UCase(res.data.status) + "  " + UCase(plan)
        m.homeScreen.callFunc("updateDeviceInfo")
        m.homeScreen.setFocus(true)
    end if
end sub

sub onTabChanged()
    for each browser in [m.movieScreen, m.seriesScreen, m.liveTvScreen, m.favoritesScreen, m.historyScreen]
        if browser.visible then browser.callFunc("leavePage")
    end for
    idx = m.topNav.activeTabIndex
    m.topNav.visible = (idx <> 0)
    m.homeScreen.visible = (idx = 0)
    m.liveTvScreen.visible = (idx = 1)
    m.movieScreen.visible = (idx = 2)
    m.seriesScreen.visible = (idx = 3)
    m.epgScreen.visible = (idx = 8)
    m.favoritesScreen.visible = (idx = 4)
    m.historyScreen.visible = (idx = 5)
    m.playlistsScreen.visible = (idx = 6)
    m.settingsScreen.visible = (idx = 7)

    if idx = 0
        m.homeScreen.callFunc("updateDeviceInfo")
        m.homeScreen.setFocus(true)
    else if idx = 1
        m.liveTvScreen.callFunc("openPage")
    else if idx = 2
        m.movieScreen.callFunc("openPage")
    else if idx = 3
        m.seriesScreen.callFunc("openPage")
    else if idx = 4
        m.favoritesScreen.callFunc("openPage")
    else if idx = 5
        m.historyScreen.callFunc("openPage")
    else if idx = 8
        m.epgScreen.setFocus(true)
    else if idx = 6
        m.playlistsScreen.callFunc("openPage")
    else if idx = 7
        m.settingsScreen.callFunc("openPage")
    end if
end sub

sub onHomeAction()
    action = m.homeScreen.selectedAction
    if action = "liveTV"
        m.topNav.activeTabIndex = 1
    else if action = "movies"
        m.topNav.activeTabIndex = 2
    else if action = "series"
        m.topNav.activeTabIndex = 3
    else if action = "epg"
        m.topNav.activeTabIndex = 8
    else if action = "favorites"
        m.topNav.activeTabIndex = 4
    else if action = "playlists"
        m.topNav.activeTabIndex = 6
    else if action = "settings"
        m.topNav.activeTabIndex = 7
    else if action = "refresh"
        source = activePlaylist(loadPlaylistsFromRegistry())
        if source = invalid
            m.topNav.activeTabIndex = 6
        else if m.reloadTask = invalid
            m.reloadTask = CreateObject("roSGNode","CatalogTask")
            m.reloadTask.observeField("result","onProviderReload")
            m.reloadTask.request = {source:source,kind:"live",stage:"categories",item:{}}
            m.homeScreen.reloadNotice = "Reloading playlist…"
            m.reloadTask.control = "run"
        end if

    end if
end sub

sub onSubScreenBack()
    ' Return to Home
    m.topNav.callFunc("setFocusToTab", 0)
    m.topNav.activeTabIndex = 0
end sub

sub onExpiryAction()
    action = m.expiryLockScreen.selectedAction
    if action = "refresh"
        initializeDevice()
    else if action = "cancelTransfer"
        m.expiryLockScreen.manualTransfer = false
        m.expiryLockScreen.visible = false
        m.topNav.visible = true
        m.top.findNode("screensContainer").visible = true
        m.settingsScreen.callFunc("openPage")
    end if
end sub

sub onSettingAction()
    action = m.settingsScreen.selectedSettingAction
    identity = loadStoredIdentity()
    if action = "toggleOwnerLock"
        if identity.credential = "" then return
        m.ownerLockTask.payload = {
            credential: identity.credential,
            ownerLock: not identity.ownerLock
        }
        m.ownerLockTask.control = "run"
    else if action = "openTransfer"
        m.topNav.visible = false
        m.top.findNode("screensContainer").visible = false
        m.expiryLockScreen.macAddress = ""
        m.expiryLockScreen.recoveryError = ""
        m.expiryLockScreen.manualTransfer = true
        m.expiryLockScreen.mode = "recovery"
        m.expiryLockScreen.visible = true
        m.expiryLockScreen.setFocus(true)
    end if
end sub

sub onOwnerLockResult()
    res = m.ownerLockTask.result
    if res = invalid or not res.ok or res.data = invalid then return
    identity = loadStoredIdentity()
    identity.ownerLock = (res.data.ownerLock = true)
    saveStoredIdentity(identity)
    m.settingsScreen.ownerLockState = identity.ownerLock
end sub

sub onProviderReload()
    result = m.reloadTask.result
    m.reloadTask = invalid
    if result.error <> ""
        m.homeScreen.reloadNotice = result.error
        return
    end if
    for each browser in [m.movieScreen,m.seriesScreen,m.liveTvScreen]
        browser.callFunc("invalidateCatalog")
    end for
    m.homeScreen.reloadNotice = "Playlist reloaded"
end sub
