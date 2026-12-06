sub init()
    m.accentBar = m.top.findNode("accentBar")
    m.badgeBg = m.top.findNode("badgeBg")
    m.badgeText = m.top.findNode("badgeText")
    m.titleLabel = m.top.findNode("titleLabel")
    m.descLabel = m.top.findNode("descLabel")
    m.splitArea = m.top.findNode("splitArea")
    m.qrImage = m.top.findNode("qrImage")
    m.qrHint = m.top.findNode("qrHint")
    m.statusLine = m.top.findNode("statusLine")
    m.macDisplay = m.top.findNode("macDisplay")
    m.keyCaption = m.top.findNode("keyCaption")
    m.keyDisplay = m.top.findNode("keyDisplay")
    m.portalLink = m.top.findNode("portalLink")
    m.actionsRow = m.top.findNode("actionsRow")
    m.btnSecondary = m.top.findNode("btnSecondary")
    m.btnSecondaryBg = m.top.findNode("btnSecondaryBg")
    m.btnSecondaryText = m.top.findNode("btnSecondaryText")
    m.btnPrimary = m.top.findNode("btnPrimary")
    m.btnPrimaryBg = m.top.findNode("btnPrimaryBg")
    m.btnPrimaryText = m.top.findNode("btnPrimaryText")
    m.noticeText = m.top.findNode("noticeText")

    m.focusedIndex = 1 ' 0 = secondary button, 1 = primary button
    m.enteredKey6 = ""
    m.enteredMac = ""
    m.activeDialogKind = ""
    onModeChanged()
end sub

sub onIdentityChanged()
    macVal = m.top.macAddress
    if macVal = invalid or macVal = ""
        macVal = m.enteredMac
    else
        m.enteredMac = macVal
    end if
    if macVal = "" then macVal = "—"
    m.macDisplay.text = macVal

    if m.top.mode = "recovery"
        if m.enteredKey6 <> ""
            m.keyDisplay.text = m.enteredKey6
        else
            m.keyDisplay.text = "Select Enter Key ->"
        end if
    else
        if m.top.deviceKey <> invalid and m.top.deviceKey <> ""
            m.keyDisplay.text = m.top.deviceKey
        else
            m.keyDisplay.text = "—"
        end if
    end if

    onPortalUrlChanged()

    if m.top.statusSummary <> invalid and m.top.statusSummary <> ""
        m.statusLine.text = m.top.statusSummary
    else
        m.statusLine.text = ""
    end if
end sub

sub onPortalUrlChanged()
    url = m.top.portalUrl
    if url = invalid or url = "" then url = "https://yestream.ai.studio/"
    if m.top.mode = "expired"
        url = "https://yestream.ai.studio/activate"
        m.portalLink.text = url
        if m.top.macAddress <> "" and m.top.deviceKey <> ""
            url = portalLogin(m.top.macAddress, m.top.deviceKey, "/me/activate")
        end if
    else
        m.portalLink.text = url
    end if
    if m.lastQrUrl = url then return
    m.lastQrUrl = url
    drawPortalQr(m.qrImage, url, 5)
end sub

sub onErrorChanged()
    if m.top.recoveryError <> invalid and m.top.recoveryError <> ""
        m.noticeText.color = "#F87171"
        m.noticeText.text = m.top.recoveryError
    end if
end sub

sub onNoticeChanged()
    if m.top.checkNotice <> invalid and m.top.checkNotice <> ""
        m.noticeText.color = "#38BDF8"
        m.noticeText.text = m.top.checkNotice
    end if
end sub

sub onModeChanged()
    mode = m.top.mode
    if mode = invalid or mode = "" then mode = "loading"

    if mode = "loading"
        m.accentBar.color = "#38BDF8"
        m.badgeBg.color = "#38BDF8"
        m.badgeText.color = "#38BDF8"
        m.badgeText.text = "VERIFYING DEVICE"
        m.titleLabel.text = "Verifying device license..."
        m.descLabel.text = "Please wait while Yestream verifies your Roku hardware identity."
        m.splitArea.visible = false
        m.actionsRow.visible = false
        m.noticeText.text = ""
    else if mode = "recovery"
        m.accentBar.color = "#38BDF8"
        m.badgeBg.color = "#38BDF8"
        m.badgeText.color = "#38BDF8"
        if m.top.manualTransfer = true
            m.badgeText.text = "TRANSFER DEVICE"
            m.titleLabel.text = "Restore from Another Device"
            m.descLabel.text = "Enter your original MAC address and 6-digit device key to transfer playlists onto this Roku."
            m.btnSecondaryText.text = "Enter Key / Edit MAC"
        else
            m.badgeText.text = "UNLOCK REQUIRED"
            m.titleLabel.text = "Device Recognized — Unlock Required"
            if m.top.recoveryMessage <> invalid and m.top.recoveryMessage <> ""
                m.descLabel.text = m.top.recoveryMessage
            else
                m.descLabel.text = "This device is owner-locked. Enter your 6-digit device key or use the web portal to unlock private playlists."
            end if
            m.btnSecondaryText.text = "Enter 6-Digit Key"
        end if
        m.qrHint.text = "Scan for Web Migrate / Portal"
        m.keyCaption.text = "6-DIGIT DEVICE KEY"
        m.splitArea.visible = true
        m.actionsRow.visible = true
        m.btnSecondary.visible = true
        m.btnPrimary.translation = [360, 0]
        m.btnPrimaryText.text = "Unlock & Restore Playlists"
        m.focusedIndex = 0
    else if mode = "retry"
        m.accentBar.color = "#FBBF24"
        m.badgeBg.color = "#FBBF24"
        m.badgeText.color = "#FBBF24"
        m.badgeText.text = "VERIFICATION INTERRUPTED"
        m.titleLabel.text = "Device Verification Interrupted"
        m.descLabel.text = "Could not safely verify your Roku hardware identifier. Retry without modifying your saved account."
        m.splitArea.visible = false
        m.actionsRow.visible = true
        m.btnSecondary.visible = false
        m.btnPrimary.translation = [180, 0]
        m.btnPrimaryText.text = "Retry Verification"
        m.focusedIndex = 1
    else if mode = "conflict" or mode = "decommissioned"
        m.accentBar.color = "#F97316"
        m.badgeBg.color = "#F97316"
        m.badgeText.color = "#FB923C"
        if mode = "decommissioned"
            m.badgeText.text = "DECOMMISSIONED"
            m.titleLabel.text = "Device Decommissioned"
            m.descLabel.text = "This device has been decommissioned. Please contact support."
            m.splitArea.visible = false
        else
            m.badgeText.text = "ACCOUNT CONFLICT"
            m.titleLabel.text = "This Device Is Linked to Another Account"
            m.descLabel.text = "This hardware identifier belongs to another MAC. Use Transfer License on the web portal or contact support."
            m.qrHint.text = "Scan for Transfer License"
            m.splitArea.visible = true
        end if
        m.actionsRow.visible = true
        m.btnSecondary.visible = false
        m.btnPrimary.translation = [180, 0]
        m.btnPrimaryText.text = "Re-check Device"
        m.focusedIndex = 1
    else
        ' expired
        m.accentBar.color = "#EF4444"
        m.badgeBg.color = "#EF4444"
        m.badgeText.color = "#F87171"
        m.badgeText.text = "SUBSCRIPTION EXPIRED"
        m.titleLabel.text = "Your trial or plan has expired."
        m.descLabel.text = "To continue enjoying Live TV, Movies, Series, and the EPG Guide, please renew or activate your device."
        m.qrHint.text = "Scan with phone to activate"
        m.keyCaption.text = "DEVICE ACTIVATION KEY"
        m.splitArea.visible = true
        m.actionsRow.visible = true
        m.btnSecondary.visible = false
        m.btnPrimary.translation = [180, 0]
        m.btnPrimaryText.text = "↻  Refresh Status"
        m.focusedIndex = 1
    end if

    onIdentityChanged()
    updateButtonFocus()
end sub

sub updateButtonFocus()
    if not m.btnSecondary.visible then m.focusedIndex = 1
    if m.focusedIndex = 0
        m.btnSecondaryBg.color = "#38BDF8"
        m.btnSecondaryText.color = "#020617"
        m.btnPrimaryBg.color = "#1E293B"
        m.btnPrimaryText.color = "#FFFFFF"
    else
        m.btnSecondaryBg.color = "#1E293B"
        m.btnSecondaryText.color = "#FFFFFF"
        m.btnPrimaryBg.color = "#38BDF8"
        m.btnPrimaryText.color = "#020617"
    end if
end sub

sub openKeyPinDialog()
    scene = m.top.getScene()
    if scene = invalid then return
    dlg = CreateObject("roSGNode", "StandardPinPadDialog")
    if dlg = invalid
        dlg = CreateObject("roSGNode", "KeyboardDialog")
        dlg.title = "Enter 6-Digit Device Key (Digits Only)"
        dlg.text = m.enteredKey6
    else
        dlg.title = "Enter 6-Digit Device Key"
        dlg.pinLength = 6
    end if
    if m.top.manualTransfer = true or m.top.macAddress = ""
        dlg.buttons = ["Save Key", "Edit MAC", "Cancel"]
    else
        dlg.buttons = ["Save Key", "Restore from Another Device", "Cancel"]
    end if
    dlg.observeField("buttonSelected", "onDialogButton")
    m.activeDialogKind = "key6"
    m.activeDialog = dlg
    scene.dialog = dlg
end sub

sub openMacEditDialog()
    scene = m.top.getScene()
    if scene = invalid then return
    dlg = CreateObject("roSGNode", "KeyboardDialog")
    dlg.title = "Edit MAC Address (AA:BB:CC:DD:EE:FF)"
    dlg.text = m.enteredMac
    dlg.buttons = ["Save MAC", "Cancel"]
    dlg.observeField("buttonSelected", "onDialogButton")
    m.activeDialogKind = "mac"
    m.activeDialog = dlg
    scene.dialog = dlg
end sub

sub onDialogButton()
    dlg = m.activeDialog
    if dlg = invalid then return
    idx = dlg.buttonSelected
    scene = m.top.getScene()

    if m.activeDialogKind = "key6"
        if idx = 0
            rawPin = ""
            if dlg.pin <> invalid
                rawPin = dlg.pin
            else if dlg.text <> invalid
                rawPin = dlg.text
            end if
            m.enteredKey6 = sanitizeKey6Input(rawPin)
            onIdentityChanged()
            m.focusedIndex = 1
            updateButtonFocus()
        else if idx = 1
            if scene <> invalid then scene.dialog = invalid
            if m.top.manualTransfer = false then m.top.manualTransfer = true
            openMacEditDialog()
            return
        end if
    else if m.activeDialogKind = "mac"
        if idx = 0 and dlg.text <> invalid
            m.enteredMac = formatMacAddressInput(dlg.text)
            m.top.macAddress = m.enteredMac
            onIdentityChanged()
        end if
    end if

    if scene <> invalid then scene.dialog = invalid
    m.activeDialog = invalid
    m.activeDialogKind = ""
end sub

function onKeyEvent(key as String, press as Boolean) as Boolean
    if not press then return false

    if key = "left" and m.btnSecondary.visible
        m.focusedIndex = 0
        updateButtonFocus()
        return true
    else if key = "right" and m.btnSecondary.visible
        m.focusedIndex = 1
        updateButtonFocus()
        return true
    end if

    if LCase(key) = "ok"
        if m.top.mode = "recovery"
            if m.focusedIndex = 0
                openKeyPinDialog()
                return true
            end if
            if m.top.recoveryCooldown = true then return true
            macToSend = m.enteredMac
            if macToSend = "" then macToSend = m.top.macAddress
            macToSend = formatMacAddressInput(macToSend)
            m.enteredKey6 = sanitizeKey6Input(m.enteredKey6)
            if not isValidMacAddress(macToSend) or not isValidKey6(m.enteredKey6)
                m.noticeText.color = "#F87171"
                m.noticeText.text = "Enter a valid MAC address (AA:BB:CC:DD:EE:FF) and 6-digit device key."
                return true
            end if
            m.noticeText.color = "#38BDF8"
            m.noticeText.text = "Unlocking device..."
            m.top.recoveryPayload = { mac: macToSend, key6: m.enteredKey6 }
            return true
        else if m.top.mode = "retry" or m.top.mode = "conflict" or m.top.mode = "decommissioned" or m.top.mode = "expired"
            m.noticeText.color = "#38BDF8"
            m.noticeText.text = "Checking status with Yestream Cloud..."
            m.top.selectedAction = "refresh"
            return true
        end if
    end if

    if key = "back" and m.top.mode = "recovery" and m.top.manualTransfer = true
        m.top.selectedAction = "cancelTransfer"
        return true
    end if

    return key <> "back"
end function
