sub init()
    m.top.onBack = false
    m.settingsList = m.top.findNode("settingsList")
    renderSettingsList()
    m.settingsList.observeField("itemSelected", "onSettingSelected")
end sub

sub onOwnerLockUpdated()
    renderSettingsList()
end sub

sub renderSettingsList()
    lockDesc = "OFF (Default): Reinstalling restores playlists automatically"
    if m.top.ownerLockState = true
        lockDesc = "ON: Reinstalling requires MAC + 6-digit device key"
    end if
    settings = []
    settings.push({ title: "Lock my device · " + lockDesc })
    settings.push({ title: "Restore from another device", desc: "Enter original MAC + 6-digit key" })
    m.settingsList.content = buildListContent(settings)
end sub

sub onSettingSelected()
    idx = m.settingsList.itemSelected
    if idx >= 0
        item = m.settingsList.content.getChild(idx)
        title = item.title
        if idx = 0
            m.top.selectedSettingAction = "toggleOwnerLock"
        else if title = "Restore from another device"
            m.top.selectedSettingAction = "openTransfer"
        else if title = "About"
            m.top.onBack = true
        end if
    end if
end sub

sub openPage()
    m.settingsList.setFocus(true)
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "back" or (key = "up" and m.settingsList.itemFocused <= 0)
        m.top.getScene().findNode("topNav").callFunc("setFocusToTab",7)
        return true
    end if
    return false
end function
