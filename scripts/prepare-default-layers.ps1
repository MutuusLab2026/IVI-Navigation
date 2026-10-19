[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

Write-Warning "prepare-default-layers.ps1 is retained for compatibility. Running the complete scenario layer preparation instead."
& (Join-Path $PSScriptRoot "prepare-scenario-layers.ps1")
exit $LASTEXITCODE

$mockRoot = Split-Path -Parent $PSScriptRoot
$sourcePath = Join-Path $mockRoot "assets/implementation/scenes/Default.svg"
$outputDirectory = Join-Path $mockRoot "assets/implementation/layers"
$expectedHash = "5E46E37C90EF18657318389C2141BDE33BEE8EE882F15D209B4425DCD6D9BEDE"
$svgNamespace = "http://www.w3.org/2000/svg"
$mapClipReference = "url(#clip8_250_2332)"

$actualHash = (Get-FileHash -LiteralPath $sourcePath -Algorithm SHA256).Hash
if ($actualHash -ne $expectedHash) {
    throw "Default.svg does not match the approved source hash. Expected $expectedHash, got $actualHash"
}

$sourceDocument = New-Object System.Xml.XmlDocument
$sourceDocument.PreserveWhitespace = $true
$sourceDocument.Load($sourcePath)

$namespaceManager = New-Object System.Xml.XmlNamespaceManager($sourceDocument.NameTable)
$namespaceManager.AddNamespace("svg", $svgNamespace)

$sourceRoot = $sourceDocument.DocumentElement
$sourceDefs = $sourceDocument.SelectSingleNode("/svg:svg/svg:defs", $namespaceManager)
$sourceMapGroup = $sourceDocument.SelectSingleNode(
    "//svg:g[@clip-path='$mapClipReference']",
    $namespaceManager
)

if (-not $sourceMapGroup -or -not $sourceDefs) {
    throw "Default.svg map group or defs were not found."
}

$mapElements = @(
    $sourceMapGroup.ChildNodes |
        Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element }
)

if ($mapElements.Count -ne 3) {
    throw "Expected exactly three map group elements, got $($mapElements.Count)."
}

if ($mapElements[0].LocalName -ne "rect" -or
    $mapElements[0].GetAttribute("fill") -ne "white" -or
    $mapElements[1].LocalName -ne "rect" -or
    $mapElements[1].GetAttribute("fill") -ne "url(#pattern4_250_2332)" -or
    $mapElements[2].LocalName -ne "g" -or
    $mapElements[2].GetAttribute("filter") -ne "url(#filter0_d_250_2332)") {
    throw "Default.svg map group structure does not match the reviewed structure."
}

function New-LayerDocument {
    param(
        [Parameter(Mandatory = $true)]
        [System.Xml.XmlNode[]]$Elements
    )

    $layerDocument = New-Object System.Xml.XmlDocument
    $layerDocument.PreserveWhitespace = $true

    $layerRoot = $layerDocument.ImportNode($sourceRoot.CloneNode($false), $true)
    [void]$layerDocument.AppendChild($layerRoot)

    $layerGroup = $layerDocument.ImportNode($sourceMapGroup.CloneNode($false), $true)
    foreach ($element in $Elements) {
        [void]$layerGroup.AppendChild($layerDocument.ImportNode($element, $true))
    }
    [void]$layerRoot.AppendChild($layerGroup)
    [void]$layerRoot.AppendChild($layerDocument.ImportNode($sourceDefs, $true))

    return $layerDocument
}

function Save-LayerDocument {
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

function New-StaticShellDocument {
    $shellDocument = New-Object System.Xml.XmlDocument
    $shellDocument.PreserveWhitespace = $true
    [void]$shellDocument.AppendChild($shellDocument.ImportNode($sourceRoot, $true))

    $shellNamespaceManager = New-Object System.Xml.XmlNamespaceManager($shellDocument.NameTable)
    $shellNamespaceManager.AddNamespace("svg", $svgNamespace)

    $shellRootGroup = $shellDocument.SelectSingleNode("/svg:svg/svg:g", $shellNamespaceManager)
    $shellDefs = $shellDocument.SelectSingleNode("/svg:svg/svg:defs", $shellNamespaceManager)
    $shellMapGroup = $shellDocument.SelectSingleNode(
        "//svg:g[@clip-path='$mapClipReference']",
        $shellNamespaceManager
    )
    $shellBackground = $shellDocument.SelectSingleNode(
        "/svg:svg/svg:g/svg:rect[@width='1920' and @height='1080' and @fill='black'][1]",
        $shellNamespaceManager
    )

    if (-not $shellRootGroup -or -not $shellDefs -or -not $shellMapGroup -or -not $shellBackground) {
        throw "Default.svg static shell structure was not found."
    }

    $shellMapElements = @(
        $shellMapGroup.ChildNodes |
            Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element }
    )
    if ($shellMapElements.Count -ne 3) {
        throw "Expected exactly three copied map group elements, got $($shellMapElements.Count)."
    }

    # Remove only the reviewed map base and embedded map raster. The original
    # search control group remains unchanged as the static map overlay.
    [void]$shellMapGroup.RemoveChild($shellMapElements[0])
    [void]$shellMapGroup.RemoveChild($shellMapElements[1])

    # Preserve the original full-screen black background while cutting out only
    # the reviewed rounded map viewport. This mask is structural and adds no new
    # visible artwork.
    $maskId = "default_dynamic_map_hole"
    $mask = $shellDocument.CreateElement("mask", $svgNamespace)
    $mask.SetAttribute("id", $maskId)
    $mask.SetAttribute("maskUnits", "userSpaceOnUse")
    $mask.SetAttribute("x", "0")
    $mask.SetAttribute("y", "0")
    $mask.SetAttribute("width", "1920")
    $mask.SetAttribute("height", "1080")

    $maskCanvas = $shellDocument.CreateElement("rect", $svgNamespace)
    $maskCanvas.SetAttribute("x", "0")
    $maskCanvas.SetAttribute("y", "0")
    $maskCanvas.SetAttribute("width", "1920")
    $maskCanvas.SetAttribute("height", "1080")
    $maskCanvas.SetAttribute("fill", "white")
    [void]$mask.AppendChild($maskCanvas)

    $mapHole = $shellDocument.CreateElement("rect", $svgNamespace)
    $mapHole.SetAttribute("x", "583")
    $mapHole.SetAttribute("y", "124")
    $mapHole.SetAttribute("width", "1280")
    $mapHole.SetAttribute("height", "820")
    $mapHole.SetAttribute("rx", "62")
    $mapHole.SetAttribute("fill", "black")
    [void]$mask.AppendChild($mapHole)

    [void]$shellDefs.AppendChild($mask)
    $shellBackground.SetAttribute("mask", "url(#$maskId)")

    return $shellDocument
}

New-Item -ItemType Directory -Force -Path $outputDirectory | Out-Null

$mapLayer = New-LayerDocument -Elements @($mapElements[0], $mapElements[1])
$overlayLayer = New-LayerDocument -Elements @($mapElements[2])
$staticShell = New-StaticShellDocument

$mapLayerPath = Join-Path $outputDirectory "Default-map.svg"
$overlayLayerPath = Join-Path $outputDirectory "Default-map-overlay.svg"
$staticShellPath = Join-Path $outputDirectory "Default-static-shell.svg"

Save-LayerDocument -Document $mapLayer -Path $mapLayerPath
Save-LayerDocument -Document $overlayLayer -Path $overlayLayerPath
Save-LayerDocument -Document $staticShell -Path $staticShellPath

Write-Host "[IVI SVG] source hash verified: $actualHash"
Write-Host "[IVI SVG] map layer: $mapLayerPath"
Write-Host "[IVI SVG] overlay layer: $overlayLayerPath"
Write-Host "[IVI SVG] static shell with transparent map viewport: $staticShellPath"
