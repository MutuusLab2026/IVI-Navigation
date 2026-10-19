[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

$mockRoot = Split-Path -Parent $PSScriptRoot
$inputDirectory = Join-Path $mockRoot "assets/design-input"
$backupDirectory = Join-Path $mockRoot "assets/reference-backup"
$sceneDirectory = Join-Path $mockRoot "assets/implementation/scenes"
$layerDirectory = Join-Path $mockRoot "assets/implementation/layers"
$manifestDirectory = Join-Path $mockRoot "assets/implementation/manifests"
$svgNamespace = "http://www.w3.org/2000/svg"

$sources = @(
    [pscustomobject]@{
        Name = "Default.svg"
        Role = "home"
        Hash = "5E46E37C90EF18657318389C2141BDE33BEE8EE882F15D209B4425DCD6D9BEDE"
    },
    [pscustomobject]@{
        Name = $null
        Role = "destination"
        Hash = "922EA20B768F1CAEF0DE201AAA7BBECD0FD67BC4E4C83108AA0A318D46D524C1"
    },
    [pscustomobject]@{
        Name = $null
        Role = "offer"
        Hash = "F1E8607D1F510B5C934133CEBB3A52822AF1DEA46C4E84B170FE544785EC1DCB"
    },
    [pscustomobject]@{
        Name = $null
        Role = "driving"
        Hash = "4FBC4E7EDB1424772BA3319777A877261D051DC3B15F45F8CE75EC15F24B1454"
    },
    [pscustomobject]@{
        Name = $null
        Role = "alert"
        Hash = "A6692444C4EF6524FD4D1B013E6942BC4B51B78A91BE80C2DB8F738F013780B9"
    }
)

function Save-SvgDocument {
    param(
        [Parameter(Mandatory = $true)]
        [System.Xml.XmlDocument]$Document,

        [Parameter(Mandatory = $true)]
        [string]$Path
    )

    $settings = New-Object System.Xml.XmlWriterSettings
    $settings.Encoding = New-Object System.Text.UTF8Encoding($false)
    $settings.Indent = $false
    $settings.OmitXmlDeclaration = $true

    $writer = [System.Xml.XmlWriter]::Create($Path, $settings)
    try {
        $Document.Save($writer)
    }
    finally {
        $writer.Dispose()
    }
}

function Open-SvgDocument {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Path
    )

    $document = New-Object System.Xml.XmlDocument
    $document.PreserveWhitespace = $true
    $document.Load($Path)
    return ,$document
}

function New-NamespaceManager {
    param(
        [Parameter(Mandatory = $true)]
        [System.Xml.XmlDocument]$Document
    )

    $manager = New-Object System.Xml.XmlNamespaceManager($Document.NameTable)
    $manager.AddNamespace("svg", $svgNamespace)
    return ,$manager
}

function Get-ElementChildren {
    param(
        [Parameter(Mandatory = $true)]
        [System.Xml.XmlNode]$Node
    )

    return @(
        $Node.ChildNodes |
            Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element }
    )
}

function Remove-PlaceholderUserCircle {
    param(
        [Parameter(Mandatory = $true)]
        [System.Xml.XmlDocument]$Document
    )

    $manager = New-NamespaceManager -Document $Document
    $matches = @($Document.SelectNodes(
        "//svg:circle[@cx='1840.5' and @cy='54' and @r='23.5' and @fill='#D9D9D9']",
        $manager
    ))
    if ($matches.Count -ne 1) {
        throw "Expected exactly one reviewed top-right placeholder user circle, got $($matches.Count)."
    }

    [void]$matches[0].ParentNode.RemoveChild($matches[0])
}

function Add-ViewportMask {
    param(
        [Parameter(Mandatory = $true)]
        [System.Xml.XmlDocument]$Document,

        [Parameter(Mandatory = $true)]
        [System.Xml.XmlElement]$Background,

        [Parameter(Mandatory = $true)]
        [System.Xml.XmlElement]$Defs,

        [Parameter(Mandatory = $true)]
        [string]$Id,

        [Parameter(Mandatory = $true)]
        [string]$X,

        [Parameter(Mandatory = $true)]
        [string]$Y,

        [Parameter(Mandatory = $true)]
        [string]$Width,

        [Parameter(Mandatory = $true)]
        [string]$Height,

        [string]$Radius = "0"
    )

    $mask = $Document.CreateElement("mask", $svgNamespace)
    $mask.SetAttribute("id", $Id)
    $mask.SetAttribute("maskUnits", "userSpaceOnUse")
    $mask.SetAttribute("x", "0")
    $mask.SetAttribute("y", "0")
    $mask.SetAttribute("width", "1920")
    $mask.SetAttribute("height", "1080")

    $canvas = $Document.CreateElement("rect", $svgNamespace)
    $canvas.SetAttribute("x", "0")
    $canvas.SetAttribute("y", "0")
    $canvas.SetAttribute("width", "1920")
    $canvas.SetAttribute("height", "1080")
    $canvas.SetAttribute("fill", "white")
    [void]$mask.AppendChild($canvas)

    $hole = $Document.CreateElement("rect", $svgNamespace)
    $hole.SetAttribute("x", $X)
    $hole.SetAttribute("y", $Y)
    $hole.SetAttribute("width", $Width)
    $hole.SetAttribute("height", $Height)
    if ($Radius -ne "0") {
        $hole.SetAttribute("rx", $Radius)
    }
    $hole.SetAttribute("fill", "black")
    [void]$mask.AppendChild($hole)

    [void]$Defs.AppendChild($mask)
    $Background.SetAttribute("mask", "url(#$Id)")
}

function New-IsolatedLayerDocument {
    param(
        [Parameter(Mandatory = $true)]
        [System.Xml.XmlDocument]$SourceDocument,

        [Parameter(Mandatory = $true)]
        [System.Xml.XmlNode[]]$Elements
    )

    $sourceManager = New-NamespaceManager -Document $SourceDocument
    $sourceRoot = $SourceDocument.DocumentElement
    $sourceDefs = $SourceDocument.SelectSingleNode("/svg:svg/svg:defs", $sourceManager)
    if (-not $sourceDefs) {
        throw "SVG defs were not found."
    }

    $layerDocument = New-Object System.Xml.XmlDocument
    $layerDocument.PreserveWhitespace = $true
    $layerRoot = $layerDocument.ImportNode($sourceRoot.CloneNode($false), $true)
    [void]$layerDocument.AppendChild($layerRoot)

    foreach ($element in $Elements) {
        [void]$layerRoot.AppendChild($layerDocument.ImportNode($element, $true))
    }
    [void]$layerRoot.AppendChild($layerDocument.ImportNode($sourceDefs, $true))

    return ,$layerDocument
}

function Get-ReferencedDefinitionIds {
    param(
        [Parameter(Mandatory = $true)]
        [System.Xml.XmlNode]$Node
    )

    $ids = New-Object 'System.Collections.Generic.HashSet[string]'
    $nodes = @($Node) + @($Node.SelectNodes(".//*"))
    foreach ($current in $nodes) {
        if (-not $current.Attributes) {
            continue
        }
        foreach ($attribute in $current.Attributes) {
            foreach ($match in [regex]::Matches($attribute.Value, 'url\(#([^\)]+)\)')) {
                [void]$ids.Add($match.Groups[1].Value)
            }
            if ($attribute.LocalName -eq "href" -and
                $attribute.Value.StartsWith("#") -and
                $attribute.Value.Length -gt 1) {
                [void]$ids.Add($attribute.Value.Substring(1))
            }
        }
    }
    return @($ids)
}

function Remove-UnusedDefinitions {
    param(
        [Parameter(Mandatory = $true)]
        [System.Xml.XmlDocument]$Document
    )

    $manager = New-NamespaceManager -Document $Document
    $defs = $Document.SelectSingleNode("/svg:svg/svg:defs", $manager)
    if (-not $defs) {
        return
    }

    $queue = New-Object 'System.Collections.Generic.Queue[string]'
    $seenIds = New-Object 'System.Collections.Generic.HashSet[string]'
    $keptNodes = New-Object System.Collections.ArrayList

    foreach ($rootChild in (Get-ElementChildren -Node $Document.DocumentElement)) {
        if ($rootChild -eq $defs) {
            continue
        }
        foreach ($id in (Get-ReferencedDefinitionIds -Node $rootChild)) {
            $queue.Enqueue($id)
        }
    }

    while ($queue.Count -gt 0) {
        $id = $queue.Dequeue()
        if (-not $seenIds.Add($id)) {
            continue
        }

        $definition = $defs.SelectSingleNode(".//*[@id='$id']", $manager)
        if (-not $definition) {
            throw "Referenced SVG definition was not found: $id"
        }

        $topLevel = $definition
        while ($topLevel.ParentNode -ne $defs) {
            $topLevel = $topLevel.ParentNode
        }

        if (-not $keptNodes.Contains($topLevel)) {
            [void]$keptNodes.Add($topLevel)
            foreach ($dependencyId in (Get-ReferencedDefinitionIds -Node $topLevel)) {
                $queue.Enqueue($dependencyId)
            }
        }
    }

    foreach ($definition in @(Get-ElementChildren -Node $defs)) {
        if (-not $keptNodes.Contains($definition)) {
            [void]$defs.RemoveChild($definition)
        }
    }
}

New-Item -ItemType Directory -Force -Path $backupDirectory, $sceneDirectory, $layerDirectory, $manifestDirectory | Out-Null

$backupManifestFiles = @()
foreach ($source in $sources) {
    if (-not $source.Name) {
        $hashMatches = @(
            Get-ChildItem -LiteralPath $inputDirectory -Filter "*.svg" |
                Where-Object { (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash -eq $source.Hash }
        )
        if ($hashMatches.Count -ne 1) {
            throw "Expected one SVG matching reviewed hash $($source.Hash), got $($hashMatches.Count)."
        }
        $source.Name = $hashMatches[0].Name
    }

    $inputPath = Join-Path $inputDirectory $source.Name
    $actualHash = (Get-FileHash -LiteralPath $inputPath -Algorithm SHA256).Hash
    if ($actualHash -ne $source.Hash) {
        throw "$($source.Name) does not match the reviewed source hash. Expected $($source.Hash), got $actualHash"
    }

    $backupPath = Join-Path $backupDirectory $source.Name
    $scenePath = Join-Path $sceneDirectory $source.Name
    Copy-Item -LiteralPath $inputPath -Destination $backupPath -Force
    Copy-Item -LiteralPath $inputPath -Destination $scenePath -Force

    foreach ($copyPath in @($backupPath, $scenePath)) {
        $copyHash = (Get-FileHash -LiteralPath $copyPath -Algorithm SHA256).Hash
        if ($copyHash -ne $source.Hash) {
            throw "Copy hash verification failed: $copyPath"
        }
    }

    $backupManifestFiles += [ordered]@{
        name = $source.Name
        source = "../design-input/$($source.Name)"
        backup = $source.Name
        implementationCopy = "../implementation/scenes/$($source.Name)"
        bytes = (Get-Item -LiteralPath $inputPath).Length
        sha256 = $source.Hash
    }
}

$offerSourceName = ($sources | Where-Object Role -eq "offer").Name
$destinationSourceName = ($sources | Where-Object Role -eq "destination").Name
$drivingSourceName = ($sources | Where-Object Role -eq "driving").Name
$alertSourceName = ($sources | Where-Object Role -eq "alert").Name

# Home shell: retain the original Home chrome and search control. Remove only
# the embedded map/base and the complete original media-player card.
$homeDocument = Open-SvgDocument -Path (Join-Path $sceneDirectory "Default.svg")
$null = Remove-PlaceholderUserCircle -Document $homeDocument
$homeManager = New-NamespaceManager -Document $homeDocument
$homeMapGroup = $homeDocument.SelectSingleNode("//svg:g[@clip-path='url(#clip8_250_2332)']", $homeManager)
$homeMediaGroup = $homeDocument.SelectSingleNode("//svg:g[@clip-path='url(#clip10_250_2332)']", $homeManager)
$homeDefs = $homeDocument.SelectSingleNode("/svg:svg/svg:defs", $homeManager)
$homeBackground = $homeDocument.SelectSingleNode(
    "/svg:svg/svg:g/svg:rect[@width='1920' and @height='1080' and @fill='black'][1]",
    $homeManager
)

if (-not $homeMapGroup -or -not $homeMediaGroup -or -not $homeDefs -or -not $homeBackground) {
    throw "Default Home structure does not match the reviewed SVG."
}

$homeMapElements = Get-ElementChildren -Node $homeMapGroup
if ($homeMapElements.Count -ne 3 -or
    $homeMapElements[0].GetAttribute("fill") -ne "white" -or
    $homeMapElements[1].GetAttribute("fill") -ne "url(#pattern4_250_2332)" -or
    $homeMapElements[2].GetAttribute("filter") -ne "url(#filter0_d_250_2332)") {
    throw "Default Home map structure does not match the reviewed SVG."
}

$originalHomeMapBase = $homeMapElements[0].CloneNode($true)
$originalHomeMapRaster = $homeMapElements[1].CloneNode($true)
$originalHomeMapOverlay = $homeMapElements[2].CloneNode($true)
$originalHomeMedia = $homeMediaGroup.CloneNode($true)

[void]$homeMapGroup.RemoveChild($homeMapElements[0])
[void]$homeMapGroup.RemoveChild($homeMapElements[1])
[void]$homeMediaGroup.ParentNode.RemoveChild($homeMediaGroup)
Add-ViewportMask -Document $homeDocument -Background $homeBackground -Defs $homeDefs `
    -Id "home_dynamic_map_hole" -X "583" -Y "124" -Width "1280" -Height "820" -Radius "62"

$homeShellPath = Join-Path $layerDirectory "Default-static-shell.svg"
Remove-UnusedDefinitions -Document $homeDocument
Save-SvgDocument -Document $homeDocument -Path $homeShellPath

# Retain reference-only map layers from the approved source. The app does not
# render these after the live Google map is connected.
$defaultSource = Open-SvgDocument -Path (Join-Path $sceneDirectory "Default.svg")
$defaultMapLayer = New-IsolatedLayerDocument -SourceDocument $defaultSource -Elements @($originalHomeMapBase, $originalHomeMapRaster)
$defaultMapOverlayLayer = New-IsolatedLayerDocument -SourceDocument $defaultSource -Elements @($originalHomeMapOverlay)
Remove-UnusedDefinitions -Document $defaultMapLayer
Remove-UnusedDefinitions -Document $defaultMapOverlayLayer
Save-SvgDocument -Document $defaultMapLayer -Path (Join-Path $layerDirectory "Default-map.svg")
Save-SvgDocument -Document $defaultMapOverlayLayer -Path (Join-Path $layerDirectory "Default-map-overlay.svg")

# Trial offer source is used for the post-accept active card background.
$offerDocument = Open-SvgDocument -Path (Join-Path $sceneDirectory $offerSourceName)
$offerManager = New-NamespaceManager -Document $offerDocument
$offerGroup = $offerDocument.SelectSingleNode("//svg:g[@clip-path='url(#clip10_250_2144)']", $offerManager)
if (-not $offerGroup) {
    throw "Trial offer card group was not found."
}

# The pre-accept and accepted-confirmation panels directly clone the reviewed
# destination-entry panel and Close-button geometry. Only text and placement
# specific to this Mock are authored.
$destinationDocument = Open-SvgDocument -Path (Join-Path $sceneDirectory $destinationSourceName)
$destinationManager = New-NamespaceManager -Document $destinationDocument
$destinationPanelFill = $destinationDocument.SelectSingleNode(
    "//svg:rect[@x='129' and @y='122' and @width='1728' and @height='788' and @rx='24']",
    $destinationManager
)
$destinationPanelBorder = $destinationDocument.SelectSingleNode(
    "//svg:rect[@x='129.5' and @y='122.5' and @width='1727' and @height='787' and @rx='23.5']",
    $destinationManager
)
$destinationCloseButton = $destinationDocument.SelectSingleNode(
    "//svg:rect[@x='1693' and @y='171.5' and @width='123' and @height='54' and @rx='27']",
    $destinationManager
)
if (-not $destinationPanelFill -or -not $destinationPanelBorder -or -not $destinationCloseButton) {
    throw "Destination-entry panel or Close-button geometry was not found."
}

# Visual target approved by the user: preserve the original filtered parent
# group and fill rect, but omit the source stroke rect so the outline does not
# visually stand out from the surrounding IVI components.
$destinationPanelGroup = $destinationPanelFill.ParentNode.CloneNode($true)
$destinationPanelGroupChildren = @(Get-ElementChildren -Node $destinationPanelGroup)
if ($destinationPanelGroupChildren.Count -lt 3 -or
    $destinationPanelGroup.GetAttribute("filter") -ne "url(#filter0_dd_250_1843)") {
    throw "Destination-entry filtered panel group does not match the reviewed SVG."
}
foreach ($contentElement in @($destinationPanelGroupChildren | Select-Object -Skip 1)) {
    [void]$destinationPanelGroup.RemoveChild($contentElement)
}
$dialogPanelFill = @(Get-ElementChildren -Node $destinationPanelGroup)[0]
$dialogPanelFill.SetAttribute("x", "200")
$dialogPanelFill.SetAttribute("y", "260")
$dialogPanelFill.SetAttribute("width", "1520")
$dialogPanelFill.SetAttribute("height", "560")
$dialogPanelFill.SetAttribute("rx", "16")
$destinationPanelReferenceLayer = New-IsolatedLayerDocument `
    -SourceDocument $destinationDocument `
    -Elements @($destinationPanelGroup)
$destinationPanelReferenceManager = New-NamespaceManager -Document $destinationPanelReferenceLayer
$destinationPanelReferenceFilter = $destinationPanelReferenceLayer.SelectSingleNode(
    "//svg:filter[@id='filter0_dd_250_1843']",
    $destinationPanelReferenceManager
)
if (-not $destinationPanelReferenceFilter) {
    throw "Destination-entry panel filter was not preserved."
}
$destinationPanelReferenceFilter.SetAttribute("x", "190")
$destinationPanelReferenceFilter.SetAttribute("y", "251")
$destinationPanelReferenceFilter.SetAttribute("width", "1540")
$destinationPanelReferenceFilter.SetAttribute("height", "580")
$destinationPanelReferencePath = Join-Path $layerDirectory "Destination-dialog-panel.svg"
Remove-UnusedDefinitions -Document $destinationPanelReferenceLayer
Save-SvgDocument -Document $destinationPanelReferenceLayer -Path $destinationPanelReferencePath

$offerLayerPath = Join-Path $layerDirectory "Trial-offer-overlay.svg"
$offerLayer = New-IsolatedLayerDocument -SourceDocument $destinationDocument -Elements @($destinationPanelGroup)
$offerLayerManager = New-NamespaceManager -Document $offerLayer
$offerDefs = $offerLayer.SelectSingleNode("/svg:svg/svg:defs", $offerLayerManager)
$offerFilter = $offerLayer.SelectSingleNode("//svg:filter[@id='filter0_dd_250_1843']", $offerLayerManager)
$offerFilter.SetAttribute("x", "190")
$offerFilter.SetAttribute("y", "251")
$offerFilter.SetAttribute("width", "1540")
$offerFilter.SetAttribute("height", "580")
$offerContent = $offerLayer.CreateElement("g", $svgNamespace)

$offerText = $offerLayer.CreateDocumentFragment()
$offerText.InnerXml = @'
<g xmlns="http://www.w3.org/2000/svg" font-family="Roboto, Noto Sans KR, Noto Sans CJK KR, sans-serif">
  <text x="264" y="350" fill="#F1F0F4" font-size="42" font-weight="600">Beginner Care Pass</text>
  <text x="264" y="405" fill="#C7C7C7" font-size="28" font-weight="400">&#xCC98;&#xC74C;&#xC774;&#xB77C; &#xB0AF;&#xC120; &#xB3C4;&#xB85C;&#xC5D0;&#xC11C;&#xB3C4;, &#xB354; &#xC548;&#xC2EC;&#xD558;&#xACE0; &#xC6B4;&#xC804;&#xD558;&#xC138;&#xC694;.</text>
  <text x="264" y="480" fill="#F1F0F4" font-size="28" font-weight="500">&#xC774;&#xBC88; &#xC8FC;&#xD589; &#xB3D9;&#xC548; &#xCD08;&#xBCF4; &#xC6B4;&#xC804;&#xC790;&#xB97C; &#xC704;&#xD55C; 3&#xAC00;&#xC9C0; &#xAE30;&#xB2A5;&#xC744; &#xCCB4;&#xD5D8;&#xD560; &#xC218; &#xC788;&#xC2B5;&#xB2C8;&#xB2E4;.</text>
  <circle cx="274" cy="530" r="5" fill="#C7C7C7"/>
  <text x="300" y="539" fill="#F1F0F4" font-size="25" font-weight="400">&#xAE09;&#xAC00;&#xC18D; &#xC5B5;&#xC81C;</text>
  <circle cx="274" cy="575" r="5" fill="#C7C7C7"/>
  <text x="300" y="584" fill="#F1F0F4" font-size="25" font-weight="400">&#xC804;&#xBC29; &#xC548;&#xC804;&#xAC70;&#xB9AC; &#xD655;&#xB300; &#xC548;&#xB0B4;</text>
  <circle cx="274" cy="620" r="5" fill="#C7C7C7"/>
  <text x="300" y="629" fill="#F1F0F4" font-size="25" font-weight="400">IC&#xB7;JC &#xACBD;&#xB85C; &#xC0AC;&#xC804;&#xC548;&#xB0B4;</text>
  <text x="264" y="690" fill="#C7C7C7" font-size="24" font-weight="400">&#xC774;&#xBC88; &#xC8FC;&#xD589; &#xC885;&#xB8CC; &#xC2DC; &#xCCB4;&#xD5D8;&#xC774; &#xC790;&#xB3D9;&#xC73C;&#xB85C; &#xC885;&#xB8CC;&#xB429;&#xB2C8;&#xB2E4;.</text>
  <text x="374" y="778" text-anchor="middle" fill="#64B5F6" font-size="28" font-weight="500">1&#xD68C; &#xCCB4;&#xD5D8;&#xD558;&#xAE30;</text>
  <text x="586" y="778" text-anchor="middle" fill="#64B5F6" font-size="28" font-weight="500">&#xB098;&#xC911;&#xC5D0;</text>
</g>
'@
[void]$offerContent.AppendChild($offerText)
[void]$offerLayer.DocumentElement.InsertBefore($offerContent, $offerDefs)
Remove-UnusedDefinitions -Document $offerLayer
Save-SvgDocument -Document $offerLayer -Path $offerLayerPath

# Accepted confirmation: same exact panel, explicit confirmation button, and no
# automatic timer. Confirmation advances the state to the lower-left active card.
$confirmationLayer = New-IsolatedLayerDocument -SourceDocument $destinationDocument -Elements @($destinationPanelGroup)
$confirmationManager = New-NamespaceManager -Document $confirmationLayer
$confirmationDefs = $confirmationLayer.SelectSingleNode("/svg:svg/svg:defs", $confirmationManager)
$confirmationFilter = $confirmationLayer.SelectSingleNode("//svg:filter[@id='filter0_dd_250_1843']", $confirmationManager)
$confirmationFilter.SetAttribute("x", "190")
$confirmationFilter.SetAttribute("y", "251")
$confirmationFilter.SetAttribute("width", "1540")
$confirmationFilter.SetAttribute("height", "580")
$confirmationContent = $confirmationLayer.CreateElement("g", $svgNamespace)
$confirmationText = $confirmationLayer.CreateDocumentFragment()
$confirmationText.InnerXml = @'
<g xmlns="http://www.w3.org/2000/svg" font-family="Roboto, Noto Sans KR, Noto Sans CJK KR, sans-serif">
  <text x="264" y="380" fill="#F1F0F4" font-size="42" font-weight="700">1&#xD68C; &#xCCB4;&#xD5D8;&#xC774; &#xC2DC;&#xC791;&#xB418;&#xC5C8;&#xC2B5;&#xB2C8;&#xB2E4;</text>
  <text x="264" y="460" fill="#C7C7C7" font-size="30" font-weight="400">Beginner Care Pass&#xC758; 3&#xAC00;&#xC9C0; &#xC8FC;&#xD589; &#xC9C0;&#xC6D0; &#xAE30;&#xB2A5;&#xC774;</text>
  <text x="264" y="506" fill="#C7C7C7" font-size="30" font-weight="400">&#xC774;&#xBC88; &#xC8FC;&#xD589; &#xB3D9;&#xC548; &#xC801;&#xC6A9;&#xB429;&#xB2C8;&#xB2E4;.</text>
  <text x="342" y="768" text-anchor="middle" fill="#64B5F6" font-size="28" font-weight="500">&#xD655;&#xC778;</text>
</g>
'@
[void]$confirmationContent.AppendChild($confirmationText)
[void]$confirmationLayer.DocumentElement.InsertBefore($confirmationContent, $confirmationDefs)
$confirmationLayerPath = Join-Path $layerDirectory "Trial-activation-confirmed-overlay.svg"
Remove-UnusedDefinitions -Document $confirmationLayer
Save-SvgDocument -Document $confirmationLayer -Path $confirmationLayerPath

# Pass-active card: restore the original driving-environment raster and
# gradient from the supplied offer card. Replace only its original content.
$activeBackgroundGroup = $offerDocument.CreateElement("g", $svgNamespace)
$activeBackgroundGroup.SetAttribute("clip-path", "url(#clip10_250_2144)")
$offerBackgroundElements = @(Get-ElementChildren -Node $offerGroup | Select-Object -First 2)
if ($offerBackgroundElements.Count -ne 2 -or
    $offerBackgroundElements[0].GetAttribute("fill") -ne "url(#pattern5_250_2144)" -or
    $offerBackgroundElements[1].GetAttribute("fill") -ne "url(#paint0_linear_250_2144)") {
    throw "Trial active background structure does not match the reviewed SVG."
}
foreach ($element in $offerBackgroundElements) {
    [void]$activeBackgroundGroup.AppendChild($element.CloneNode($true))
}
$activeLayer = New-IsolatedLayerDocument -SourceDocument $offerDocument -Elements @($activeBackgroundGroup)
$activeDefs = $activeLayer.SelectSingleNode("/svg:svg/svg:defs", (New-NamespaceManager -Document $activeLayer))
$activeText = $activeLayer.CreateDocumentFragment()
$activeText.InnerXml = @'
<g xmlns="http://www.w3.org/2000/svg" font-family="Roboto, Noto Sans KR, Noto Sans CJK KR, sans-serif">
  <text x="77" y="650" fill="white" font-size="23" font-weight="500">Beginner Care Pass</text>
  <text x="77" y="710" fill="white" font-size="34" font-weight="700">1&#xD68C; &#xCCB4;&#xD5D8;&#xAD8C; &#xC0AC;&#xC6A9; &#xC911;</text>
  <text x="77" y="790" fill="white" font-size="20" font-weight="500">&#xC8FC;&#xD589; &#xC9C0;&#xC6D0; 3&#xAC1C; &#xAE30;&#xB2A5;</text>
  <text x="77" y="826" fill="white" font-size="20" font-weight="500">&#xC774;&#xBC88; &#xC8FC;&#xD589; &#xC885;&#xB8CC;&#xAE4C;&#xC9C0;</text>
</g>
'@
[void]$activeLayer.DocumentElement.InsertBefore($activeText, $activeDefs)
$activeLayerPath = Join-Path $layerDirectory "Trial-active-overlay.svg"
Remove-UnusedDefinitions -Document $activeLayer
Save-SvgDocument -Document $activeLayer -Path $activeLayerPath

# Driving shell: retain only the IVI chrome and map controls. All navigation
# guidance and route-summary panels are supplied by the newer source SVG layers,
# so the legacy panels must not remain embedded in this shell.
$drivingDocument = Open-SvgDocument -Path (Join-Path $sceneDirectory $drivingSourceName)
$null = Remove-PlaceholderUserCircle -Document $drivingDocument
$drivingManager = New-NamespaceManager -Document $drivingDocument
$drivingRootGroup = $drivingDocument.SelectSingleNode("/svg:svg/svg:g", $drivingManager)
$drivingDefs = $drivingDocument.SelectSingleNode("/svg:svg/svg:defs", $drivingManager)
$drivingBackground = $drivingDocument.SelectSingleNode(
    "/svg:svg/svg:g/svg:rect[@width='1920' and @height='1080' and @fill='black'][1]",
    $drivingManager
)
$drivingMap = $drivingDocument.SelectSingleNode(
    "/svg:svg/svg:g/svg:rect[@x='-841' and @y='-784' and @width='3951' and @height='1845' and @fill='url(#pattern0_250_2667)']",
    $drivingManager
)
$drivingRouteSummary = $drivingDocument.SelectSingleNode(
    "//svg:g[@filter='url(#filter4_dd_250_2667)']",
    $drivingManager
)

if (-not $drivingRootGroup -or -not $drivingDefs -or -not $drivingBackground -or
    -not $drivingMap -or -not $drivingRouteSummary) {
    throw "Driving screen structure does not match the reviewed SVG."
}

[void]$drivingRootGroup.RemoveChild($drivingMap)
$drivingRootElements = @(Get-ElementChildren -Node $drivingRootGroup)
$routeSummaryIndex = [Array]::IndexOf($drivingRootElements, $drivingRouteSummary)
if ($routeSummaryIndex -lt 0 -or $routeSummaryIndex -ge ($drivingRootElements.Count - 1)) {
    throw "Driving route-summary or direction-guidance boundary was not found."
}

foreach ($navigationElement in @($drivingRootElements | Select-Object -Skip $routeSummaryIndex)) {
    [void]$drivingRootGroup.RemoveChild($navigationElement)
}

Add-ViewportMask -Document $drivingDocument -Background $drivingBackground -Defs $drivingDefs `
    -Id "driving_dynamic_map_hole" -X "0" -Y "108" -Width "1920" -Height "843"

$drivingShellPath = Join-Path $layerDirectory "Driving-static-shell.svg"
Remove-UnusedDefinitions -Document $drivingDocument
Save-SvgDocument -Document $drivingDocument -Path $drivingShellPath

# Route-start overview: retain the supplied driving chrome and every left-side
# map control, but remove the route-summary card and every direction-guidance
# element that follows it. The live map remains visible through the same full
# map viewport. The approved Home search control is layered by the app without
# altering its original SVG geometry.
$overviewDocument = Open-SvgDocument -Path (Join-Path $sceneDirectory $drivingSourceName)
$null = Remove-PlaceholderUserCircle -Document $overviewDocument
$overviewManager = New-NamespaceManager -Document $overviewDocument
$overviewRootGroup = $overviewDocument.SelectSingleNode("/svg:svg/svg:g", $overviewManager)
$overviewDefs = $overviewDocument.SelectSingleNode("/svg:svg/svg:defs", $overviewManager)
$overviewBackground = $overviewDocument.SelectSingleNode(
    "/svg:svg/svg:g/svg:rect[@width='1920' and @height='1080' and @fill='black'][1]",
    $overviewManager
)
$overviewMap = $overviewDocument.SelectSingleNode(
    "/svg:svg/svg:g/svg:rect[@x='-841' and @y='-784' and @width='3951' and @height='1845' and @fill='url(#pattern0_250_2667)']",
    $overviewManager
)
$overviewRouteSummary = $overviewDocument.SelectSingleNode(
    "//svg:g[@filter='url(#filter4_dd_250_2667)']",
    $overviewManager
)

if (-not $overviewRootGroup -or -not $overviewDefs -or -not $overviewBackground -or
    -not $overviewMap -or -not $overviewRouteSummary) {
    throw "Map overview structure does not match the reviewed driving SVG."
}

[void]$overviewRootGroup.RemoveChild($overviewMap)
$overviewRootElements = @(Get-ElementChildren -Node $overviewRootGroup)
$routeSummaryIndex = [Array]::IndexOf($overviewRootElements, $overviewRouteSummary)
if ($routeSummaryIndex -lt 0 -or $routeSummaryIndex -ge ($overviewRootElements.Count - 1)) {
    throw "Map overview route-summary or direction-guidance boundary was not found."
}

foreach ($routeElement in @($overviewRootElements | Select-Object -Skip $routeSummaryIndex)) {
    [void]$overviewRootGroup.RemoveChild($routeElement)
}

Add-ViewportMask -Document $overviewDocument -Background $overviewBackground -Defs $overviewDefs `
    -Id "map_overview_dynamic_map_hole" -X "0" -Y "108" -Width "1920" -Height "843"

$overviewShellPath = Join-Path $layerDirectory "Map-overview-static-shell.svg"
Remove-UnusedDefinitions -Document $overviewDocument
Save-SvgDocument -Document $overviewDocument -Path $overviewShellPath

# Following-distance alert: the banner is the sole additional root-level group
# in the supplied alert scene.
$alertDocument = Open-SvgDocument -Path (Join-Path $sceneDirectory $alertSourceName)
$alertManager = New-NamespaceManager -Document $alertDocument
$alertGroup = $alertDocument.SelectSingleNode("//svg:g[@filter='url(#filter5_d_250_2777)']", $alertManager)
if (-not $alertGroup) {
    throw "Following-distance alert group was not found."
}
$alertElements = Get-ElementChildren -Node $alertGroup
if ($alertElements.Count -ne 7 -and $alertGroup.SelectSingleNode(".//svg:rect[@x='128' and @y='412' and @width='677' and @height='244' and @fill='#D71921']", $alertManager) -eq $null) {
    throw "Following-distance alert geometry does not match the reviewed SVG."
}
$alertLayer = New-IsolatedLayerDocument -SourceDocument $alertDocument -Elements @($alertGroup)
$alertLayerPath = Join-Path $layerDirectory "Following-distance-alert-overlay.svg"
Remove-UnusedDefinitions -Document $alertLayer
Save-SvgDocument -Document $alertLayer -Path $alertLayerPath

$backupManifest = [ordered]@{
    canvas = [ordered]@{ width = 1920; height = 1080; viewBox = "0 0 1920 1080" }
    files = $backupManifestFiles
}
$backupManifest | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $backupDirectory "manifest.json") -Encoding UTF8

$scenarioManifest = [ordered]@{
    canvas = [ordered]@{ width = 1920; height = 1080; viewBox = "0 0 1920 1080" }
    visualPolicy = [ordered]@{
        generatedVisualElements = $true
        generatedVisualScope = "source-panel trial dialogs and source-image pass-active card"
        suppliedSvgElementsOnly = $false
        liveMapReplacesEmbeddedMap = $true
    }
    scenes = @(
        [ordered]@{
            id = "home"
            shell = "../layers/Default-static-shell.svg"
            source = "../scenes/Default.svg"
            omittedOriginalGroup = "media player card"
            mapViewport = [ordered]@{ x = 583; y = 124; width = 1280; height = 820; radius = 62 }
        },
        [ordered]@{
            id = "trial-offer"
            baseScene = "home"
            overlay = "../layers/Trial-offer-overlay.svg"
            source = "../scenes/$destinationSourceName"
            visualSource = "AAOS-reference 1520x560 dialog ratio; destination-entry fill/shadow; blue text actions"
            bounds = [ordered]@{ x = 200; y = 260; width = 1520; height = 560; radius = 16 }
        },
        [ordered]@{
            id = "destination-dialog-panel-reference"
            baseScene = "home"
            overlay = "../layers/Destination-dialog-panel.svg"
            source = "../scenes/$destinationSourceName"
            visualSource = "AAOS-reference 1520x560 dialog ratio; filtered fill; visible stroke intentionally omitted"
            bounds = [ordered]@{ x = 200; y = 260; width = 1520; height = 560; radius = 16 }
        },
        [ordered]@{
            id = "trial-activation-confirmed"
            baseScene = "home"
            overlay = "../layers/Trial-activation-confirmed-overlay.svg"
            source = "../scenes/$destinationSourceName"
            visualSource = "AAOS-reference 1520x560 dialog ratio; location-dialog text hierarchy; blue text action"
            bounds = [ordered]@{ x = 200; y = 260; width = 1520; height = 560; radius = 16 }
        },
        [ordered]@{
            id = "trial-active"
            baseScene = "home"
            overlay = "../layers/Trial-active-overlay.svg"
            visualSource = "supplied trial-card driving image and gradient"
            content = "status text only; no control action"
        },
        [ordered]@{
            id = "map-overview"
            shell = "../layers/Map-overview-static-shell.svg"
            searchOverlay = "../layers/Default-map-overlay.svg"
            source = "../scenes/$drivingSourceName"
            omittedOriginalElements = @(
                "direction guidance",
                "route duration/distance/arrival summary"
            )
            retainedOriginalElements = "left-side map controls and IVI chrome"
            mapViewport = [ordered]@{ x = 0; y = 108; width = 1920; height = 843; radius = 0 }
        },
        [ordered]@{
            id = "driving"
            shell = "../layers/Driving-static-shell.svg"
            source = "../scenes/$drivingSourceName"
            dynamicText = @(
                "route duration",
                "route distance",
                "estimated arrival time"
            )
            mapViewport = [ordered]@{ x = 0; y = 108; width = 1920; height = 843; radius = 0 }
        },
        [ordered]@{
            id = "following-distance-alert"
            baseScene = "driving"
            overlay = "../layers/Following-distance-alert-overlay.svg"
            source = "../scenes/$alertSourceName"
            bounds = [ordered]@{ x = 128; y = 412; width = 677; height = 244; radius = 20 }
        }
    )
    deferred = @(
        "pass-active panel and target Feature list",
        "Safe Default one-time notification",
        "Driving Report final values and exit action",
        "A/B test scenes"
    )
}
$scenarioManifest | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $manifestDirectory "Scenario.layers.json") -Encoding UTF8

Write-Host "[IVI SVG] five reviewed source hashes verified"
Write-Host "[IVI SVG] Home shell: $homeShellPath"
Write-Host "[IVI SVG] Destination dialog panel reference: $destinationPanelReferencePath"
Write-Host "[IVI SVG] Trial offer overlay: $offerLayerPath"
Write-Host "[IVI SVG] Trial activation confirmation overlay: $confirmationLayerPath"
Write-Host "[IVI SVG] Trial active overlay: $activeLayerPath"
Write-Host "[IVI SVG] Map overview shell: $overviewShellPath"
Write-Host "[IVI SVG] Driving shell: $drivingShellPath"
Write-Host "[IVI SVG] Following-distance alert overlay: $alertLayerPath"
