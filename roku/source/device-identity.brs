' device-identity.brs - Canonical v1 OS hardware identity & secure registry store for Roku

function normalizeRawOsId(raw as dynamic) as dynamic
    if type(raw) <> "roString" and type(raw) <> "String" then return invalid
    normalized = raw.Trim()
    if Left(normalized, 1) = "{" then normalized = Mid(normalized, 2)
    if Right(normalized, 1) = "}" then normalized = Left(normalized, Len(normalized) - 1)
    normalized = LCase(normalized)
    if Len(normalized) < 4 then return invalid
    if normalized = "9774d56d682e549c" then return invalid
    if normalized = "unknown" or normalized = "null" or normalized = "none" or normalized = "n/a" or normalized = "undefined" or normalized = "invalid"
        return invalid
    end if
    ' Reject all-zeros / colon-dash zero strings
    stripped = normalized.Replace("-", "").Replace(":", "")
    if Len(stripped) > 0 and stripped.Replace("0", "") = "" then return invalid
    return normalized
end function

function deriveRokuHardwareIdentity() as object
    info = CreateObject("roDeviceInfo")
    channelClientId = info.GetChannelClientId()
    normalized = normalizeRawOsId(channelClientId)
    if normalized = invalid
        return {
            ok: false,
            hardwareFingerprint: invalid,
            hwidStrength: "weak",
            error: "GetChannelClientId unavailable"
        }
    end if

    canonicalInput = "yestream:v1:roku:" + normalized
    digestHex = LCase(sha256(canonicalInput))
    if Len(digestHex) <> 64
        return {
            ok: false,
            hardwareFingerprint: invalid,
            hwidStrength: "weak",
            error: "Invalid SHA-256 digest length"
        }
    end if

    return {
        ok: true,
        hardwareFingerprint: "v1:" + digestHex,
        hwidStrength: "strong"
    }
end function

function normalizeMacInput(raw as string) as string
    upper = UCase(raw.Trim())
    hexOnly = ""
    for i = 1 to Len(upper)
        ch = Mid(upper, i, 1)
        if (ch >= "0" and ch <= "9") or (ch >= "A" and ch <= "F")
            hexOnly = hexOnly + ch
        end if
    end for
    if Len(hexOnly) = 12
        return Mid(hexOnly, 1, 2) + ":" + Mid(hexOnly, 3, 2) + ":" + Mid(hexOnly, 5, 2) + ":" + Mid(hexOnly, 7, 2) + ":" + Mid(hexOnly, 9, 2) + ":" + Mid(hexOnly, 11, 2)
    end if
    return upper
end function

function formatMacAddressInput(raw as string) as string
    upper = UCase(raw)
    hexOnly = ""
    for i = 1 to Len(upper)
        ch = Mid(upper, i, 1)
        if (ch >= "0" and ch <= "9") or (ch >= "A" and ch <= "F")
            hexOnly = hexOnly + ch
            if Len(hexOnly) = 12 then exit for
        end if
    end for
    out = ""
    for i = 1 to Len(hexOnly) step 2
        if out <> "" then out = out + ":"
        out = out + Mid(hexOnly, i, 2)
    end for
    return out
end function

function isValidMacAddress(raw as string) as boolean
    formatted = formatMacAddressInput(raw)
    return Len(formatted) = 17
end function

function sanitizeKey6Input(raw as string) as string
    digits = ""
    for i = 1 to Len(raw)
        ch = Mid(raw, i, 1)
        if ch >= "0" and ch <= "9"
            digits = digits + ch
            if Len(digits) = 6 then exit for
        end if
    end for
    return digits
end function

function isValidKey6(raw as string) as boolean
    return Len(sanitizeKey6Input(raw.Trim())) = 6 and Len(raw.Trim()) = 6
end function

' Load stored identity from registry (never generates local MAC or key6)
function loadStoredIdentity() as object
    sec = CreateObject("roRegistrySection", "yestream")
    stored = {
        mac: "",
        key6: "",
        credential: "",
        v1Bound: false,
        ownerLock: false,
        entitlement: invalid
    }

    if sec.Exists("mac_address") then stored.mac = sec.Read("mac_address")
    if sec.Exists("key6") then stored.key6 = sec.Read("key6")
    if sec.Exists("credential") then stored.credential = sec.Read("credential")
    if sec.Exists("v1_bound") then stored.v1Bound = (sec.Read("v1_bound") = "1")
    if sec.Exists("owner_lock") then stored.ownerLock = (sec.Read("owner_lock") = "1")

    return stored
end function

' Save server-authoritative identity to registry (never persists hardwareFingerprint)
sub saveStoredIdentity(stored as object)
    if stored = invalid then return
    sec = CreateObject("roRegistrySection", "yestream")

    if stored.mac <> invalid and stored.mac <> ""
        sec.Write("mac_address", stored.mac)
    end if

    if stored.key6 <> invalid and stored.key6 <> ""
        sec.Write("key6", stored.key6)
    end if

    if stored.credential <> invalid and stored.credential <> ""
        sec.Write("credential", stored.credential)
    end if

    if stored.ownerLock = true
        sec.Write("owner_lock", "1")
    else
        sec.Write("owner_lock", "0")
    end if

    if stored.v1Bound = true
        sec.Write("v1_bound", "1")
    end if

    sec.Flush()
end sub

function isRegistered() as boolean
    sec = CreateObject("roRegistrySection", "yestream")
    return sec.Exists("credential") and sec.Read("credential") <> ""
end function
