sub updateCard()
    item = m.top.itemContent
    if item = invalid then return
    m.top.findNode("poster").uri = item.hdPosterUrl
    m.top.findNode("title").text = item.title
end sub
