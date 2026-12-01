function deviceRequest(url as string, credential as string, payload as dynamic, methodOverride = "" as string) as object
    port = CreateObject("roMessagePort")
    transfer = CreateObject("roUrlTransfer")
    transfer.SetPort(port)
    transfer.SetUrl(url)
    transfer.SetCertificatesFile("common:/certs/ca-bundle.crt")
    transfer.InitClientCertificates()
    transfer.AddHeader("Content-Type", "application/json")
    if credential <> "" then transfer.AddHeader("Authorization", "Bearer " + credential)
    if methodOverride <> "" then transfer.SetRequest(methodOverride)
    if payload = invalid
        started = transfer.AsyncGetToString()
    else
        started = transfer.AsyncPostFromString(FormatJson(payload))
    end if
    result = { ok: false, code: 0, data: invalid }
    if not started then return result
    event = wait(30000, port)
    if type(event) <> "roUrlEvent"
        transfer.AsyncCancel()
        return result
    end if
    result.code = event.GetResponseCode()
    body = event.GetString()
    if body <> invalid and body <> ""
        parsed = ParseJson(body)
        if type(parsed) = "roAssociativeArray" then result.data = parsed
    end if
    result.ok = (result.code >= 200 and result.code < 300 and type(result.data) = "roAssociativeArray")
    return result
end function

function registerDevice(payload as object) as object
    cfg = getYestreamConfig()
    return deviceRequest(cfg.registerEndpoint, "", payload)
end function

function recoverDevice(payload as object) as object
    cfg = getYestreamConfig()
    return deviceRequest(cfg.recoverEndpoint, "", payload)
end function

function syncPlaylists(credential as string) as object
    cfg = getYestreamConfig()
    if credential = "" then return { ok: false, code: 401, data: invalid }
    return deviceRequest(cfg.syncEndpoint, credential, invalid)
end function

function setDeviceOwnerLock(credential as string, ownerLock as boolean) as object
    cfg = getYestreamConfig()
    if credential = "" then return { ok: false, code: 401, data: invalid }
    return deviceRequest(cfg.ownerLockEndpoint, credential, { ownerLock: ownerLock }, "PATCH")
end function
