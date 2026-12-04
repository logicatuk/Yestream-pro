sub init()
    m.list = m.top.findNode("list")
    m.list.observeField("itemSelected","selectRow")
    m.list.observeField("itemFocused","showPoster")
    m.grid = m.top.findNode("grid")
    m.grid.observeField("itemSelected","selectRow")
    m.video = m.top.findNode("video")
    m.video.observeField("state","videoChanged")
    m.history = []
    m.categoryCache = {}
end sub

sub openPage()
    leavePage()
    m.history = []
    sources = loadPlaylistsFromRegistry()
    m.kind = m.top.kind
    m.source = activePlaylist(sources)
    if m.kind = "favorites" or m.kind = "history"
        renderCollection()
        return
    end if
    titles = {live:"Live TV", movie:"Movies", series:"Series"}
    page = {stage:"sources", title:titles[m.top.kind], rows:sources, hint:"Select a playlist", index:0}
    if sources.count() = 0 then page.hint = "Add or sync a playlist in Playlists."
    render(page)
    source = activePlaylist(sources)
    if source <> invalid then openSource(source)
end sub

sub leavePage()
    if m.task <> invalid
        m.task.unobserveField("result")
        m.task.control = "stop"
        m.task = invalid
    end if
    if m.video.visible then closeVideo()
end sub

sub render(page as object)
    m.page = page
    m.top.findNode("heading").text = page.title
    m.top.findNode("notice").text = page.hint
    m.top.findNode("summary").text = valueOr(page.description,"")
    useGrid = (page.stage = "items" and m.kind <> "live") or page.stage = "collection"
    m.grid.visible = useGrid
    m.list.visible = not useGrid
    m.top.findNode("art").visible = not useGrid
    m.active = m.list
    if useGrid then m.active = m.grid
    m.active.content = buildListContent(page.rows)
    if page.rows.count() > 0 then m.active.jumpToItem = page.index
    showPoster()
    if page.rows.count() > 0 then m.active.setFocus(true) else m.top.setFocus(true)
end sub

sub showPoster()
    if m.page = invalid then return
    uri = valueOr(m.page.poster,"")
    idx = m.list.itemFocused
    if idx >= 0 and idx < m.page.rows.count()
        uri = valueOr(m.page.rows[idx].poster,uri)
    end if
    m.top.findNode("art").uri = uri
end sub

sub remember()
    m.page.index = m.active.itemFocused
    m.history.push(m.page)
end sub

sub openSource(source as object)
    if formatJson(source) <> m.sourceSignature then m.categoryCache = {}
    m.sourceSignature = formatJson(source)
    m.source = source
    requestPage("categories",source.name,{})
end sub

sub requestPage(stage as string, title as string, item as object)
    remember()
    m.pendingCategory = ""
    if stage = "items" and item.id <> invalid
        m.pendingCategory = item.id.toStr()
        if m.categoryCache.DoesExist(m.pendingCategory)
            render(m.categoryCache[m.pendingCategory])
            return
        end if
    end if
    render({stage:stage,title:title,rows:[],index:0,hint:"Loading...",poster:valueOr(item.poster,"")})
    m.task = CreateObject("roSGNode","CatalogTask")
    m.task.observeField("result","pageLoaded")
    m.task.request = {source:m.source,kind:m.kind,stage:stage,item:item}
    m.task.control = "run"
end sub

sub pageLoaded()
    result = m.task.result
    m.task = invalid
    m.page.rows = result.rows
    m.page.description = result.description
    if result.poster <> "" then m.page.poster = result.poster
    hints = {categories:"Choose a category",items:"Choose a title · ✱ Favorites",details:"Choose playback"}
    m.page.hint = hints[m.page.stage]
    if result.rows.count() = 0 then m.page.hint = "No titles available"
    if result.error <> "" then m.page.hint = result.error
    if m.pendingCategory <> "" and result.error = ""
        if m.categoryCache.count() >= 6 then m.categoryCache = {}
        m.categoryCache[m.pendingCategory] = m.page
    end if
    render(m.page)
end sub

sub selectRow()
    row = m.page.rows[m.active.itemSelected]
    if m.page.stage = "collection"
        m.kind = row.mediaKind
    end if
    if m.page.stage = "items" or m.page.stage = "collection" then m.selectedTitle = row
    if m.page.stage = "sources"
        openSource(row)
    else if m.page.stage = "categories"
        if row.children <> invalid
            remember()
            render({stage:"items",title:row.title,rows:row.children,index:0,hint:"Choose a title · ✱ Favorites"})
        else
            requestPage("items",row.title,row)
        end if
    else if (m.page.stage = "items" or m.page.stage = "collection") and m.kind <> "live"
        if m.source.type = "m3u"
            remember()
            render({stage:"details",title:row.title,poster:row.poster,rows:[{title:"Play",url:row.url}],index:0,hint:"From your playlist"})
        else
            requestPage("details",row.title,row)
        end if
    else
        content = CreateObject("roSGNode","ContentNode")
        content.url = row.url
        content.title = row.title
        if instr(1,lcase(row.url),".m3u8") > 0 then content.streamFormat = "hls"
        m.historyRecorded = false
        m.video.content = content
        m.video.visible = true
        m.video.setFocus(true)
        m.video.control = "play"
    end if
end sub

sub closeVideo()
    m.video.control = "stop"
    m.video.visible = false
    m.active.setFocus(true)
end sub

sub videoChanged()
    if not m.video.visible then return
    if m.video.state = "playing" and not m.historyRecorded
        storeTitle("history",m.selectedTitle)
        m.historyRecorded = true
    end if
    if m.video.state = "error" or m.video.state = "finished"
        if m.video.state = "error" then m.top.findNode("notice").text = "This stream could not be played."
        closeVideo()
    end if
end sub

function onKeyEvent(key as string, press as boolean) as boolean
    if not press then return false
    if key = "options" and not m.video.visible and (m.page.stage = "items" or m.page.stage = "collection")
        i = m.active.itemFocused
        if i >= 0 and i < m.page.rows.count()
            row = m.page.rows[i]
            if m.page.stage = "collection" then m.kind = row.mediaKind
            storeTitle("favorites",row)
            if m.page.stage = "collection" then renderCollection()
        end if
        return true
    end if
    if key = "up" and not m.video.visible and m.active <> invalid
        firstRowSize = 1
        if m.grid.visible then firstRowSize = 6
        if m.active.itemFocused < firstRowSize
            nav = m.top.getScene().findNode("topNav")
            nav.callFunc("setFocusToTab",nav.activeTabIndex)
            return true
        end if
    end if
    if key <> "back" then return false
    if m.video.visible
        closeVideo()
    else
        leavePage()
        if m.history.count() > 0
            render(m.history.pop())
        else
            m.top.getScene().findNode("topNav").callFunc("setFocusToTab",0)
        end if
    end if
    return true
end function

sub invalidateCatalog()
    m.categoryCache = {}
end sub

function collectionRows(name as string) as object
    if m.source = invalid or m.source.id = invalid then return []
    section = CreateObject("roRegistrySection","yestream_library")
    raw = section.read(name + "_" + m.source.id.toStr())
    if raw = "" then return []
    rows = parseJson(raw)
    if type(rows) = "roArray" then return rows
    return []
end function

sub renderCollection()
    title = "Favorites"
    if m.top.kind = "history" then title = "History"
    rows = collectionRows(m.top.kind)
    hint = "Choose a title"
    if rows.count() = 0 then hint = "No titles yet"
    render({stage:"collection",title:title,rows:rows,index:0,hint:hint})
end sub

sub storeTitle(name as string, row as dynamic)
    if row = invalid or m.source = invalid or m.source.id = invalid then return
    rows = collectionRows(name)
    row.mediaKind = m.kind
    found = false
    for i = 0 to rows.count() - 1
        other = rows[i]
        if other.mediaKind = row.mediaKind and other.id = row.id and other.url = row.url
            rows.delete(i)
            found = true
            exit for
        end if
    end for
    if name = "history" or not found then rows.unshift(row)
    if name = "history" and rows.count() > 40 then rows.pop()
    section = CreateObject("roRegistrySection","yestream_library")
    saved = section.write(name + "_" + m.source.id.toStr(),formatJson(rows))
    if saved then saved = section.flush()
    if not saved
        m.top.findNode("notice").text = "Unable to save on this device."
    else if name = "favorites"
        if found then m.top.findNode("notice").text = "Removed from Favorites" else m.top.findNode("notice").text = "Added to Favorites"
    end if
end sub
