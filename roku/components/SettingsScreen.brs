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
    settings.push({ title: "Lock my device", desc: lockDesc })
    settings.push({ title: "Restore from another device", desc: "Enter original MAC + 6-digit key" })
    settings.push({ title: "Connectivity", desc: "Network settings" })
    settings.push({ title: "Parental Lock", desc: "Content restrictions" })
    settings.push({ title: "About", desc: "Version and support" })
    settings.push({ title: "Logout", desc: "Sign out" })
    m.settingsList.content = buildListContent(settings)
end sub

sub onSettingSelected()
    idx = m.settingsList.itemSelected
    if idx >= 0
        item = m.settingsList.content.getChild(idx)
        title = item.title
        if title = "Lock my device"
            m.top.selectedSettingAction = "toggleOwnerLock"
        else if title = "Restore from another device"
            m.top.selectedSettingAction = "openTransfer"
        else if title = "About"
            m.top.onBack = true
        end if
    end if
end sub

sub onKeyDown(key as Integer)
    if key = 283
        m.top.onBack = true
    end if
end sub
