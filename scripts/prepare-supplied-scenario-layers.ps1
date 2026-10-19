[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

$mockRoot = Split-Path -Parent $PSScriptRoot
$sourceRoot = Join-Path $mockRoot "assets/source"
$targetRoot = Join-Path $mockRoot "assets/implementation/layers/source-refresh"
$svgNamespace = "http://www.w3.org/2000/svg"

New-Item -ItemType Directory -Force -Path $targetRoot | Out-Null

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

function Prune-UnusedDefinitions {
    param(
        [Parameter(Mandatory = $true)]
        [System.Xml.XmlDocument]$Document,

        [Parameter(Mandatory = $true)]
        [System.Xml.XmlElement]$VisibleRoot
    )

    $manager = New-Object System.Xml.XmlNamespaceManager($Document.NameTable)
    $manager.AddNamespace("svg", $svgNamespace)
    $definitions = $Document.SelectSingleNode("/svg:svg/svg:defs", $manager)
    if (-not $definitions) {
        return
    }

    $nodesById = @{}
    foreach ($node in @($definitions.SelectNodes(".//*[@id]"))) {
        $nodesById[$node.GetAttribute("id")] = $node
    }

    $requiredIds = [System.Collections.Generic.HashSet[string]]::new()
    $pending = New-Object System.Collections.Generic.Queue[string]
    $referencePattern = 'url\(#([^\)]+)\)|(?:href|xlink:href)="#([^"]+)"'

    function Add-References {
        param([string]$Markup)
        foreach ($match in [System.Text.RegularExpressions.Regex]::Matches($Markup, $referencePattern)) {
            $identifier = if ($match.Groups[1].Success) {
                $match.Groups[1].Value
            }
            else {
                $match.Groups[2].Value
            }
            if ($identifier -and $requiredIds.Add($identifier)) {
                $pending.Enqueue($identifier)
            }
        }
    }

    Add-References $VisibleRoot.OuterXml
    while ($pending.Count -gt 0) {
        $identifier = $pending.Dequeue()
        if ($nodesById.ContainsKey($identifier)) {
            Add-References $nodesById[$identifier].OuterXml
        }
    }

    $definitionChildren = @(
        $definitions.ChildNodes |
            Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element }
    )
    foreach ($child in $definitionChildren) {
        $ids = New-Object System.Collections.Generic.List[string]
        if ($child.HasAttribute("id")) {
            $ids.Add($child.GetAttribute("id"))
        }
        foreach ($descendant in @($child.SelectNodes(".//*[@id]"))) {
            $ids.Add($descendant.GetAttribute("id"))
        }
        if ($ids.Count -gt 0 -and -not ($ids | Where-Object { $requiredIds.Contains($_) })) {
            [void]$definitions.RemoveChild($child)
        }
    }
}

function Export-Layer {
    param(
        [Parameter(Mandatory = $true)]
        [string]$SourcePattern,

        [Parameter(Mandatory = $true)]
        [string]$TargetName,

        [Parameter(Mandatory = $true)]
        [int[]]$KeepIndices,

        [scriptblock]$Modify
    )

    if ($SourcePattern -match '^07_STAGE_([123])$') {
        $stageNumber = $Matches[1]
        $sourceFiles = @(Get-ChildItem -LiteralPath $sourceRoot -Filter "07_*.svg" -File |
            Where-Object { $_.Name -match "\($stageNumber\)" })
    }
    elseif ($SourcePattern -eq "07_SAFETY") {
        $sourceFiles = @(Get-ChildItem -LiteralPath $sourceRoot -Filter "07_*.svg" -File |
            Where-Object { $_.Name -notmatch '\([123]\)' })
    }
    else {
        $sourceFiles = @(Get-ChildItem -LiteralPath $sourceRoot -Filter $SourcePattern -File)
    }
    if ($sourceFiles.Count -ne 1) {
        throw "Expected one source for '$SourcePattern', found $($sourceFiles.Count)."
    }
    $sourceName = $sourceFiles[0].Name

    $document = New-Object System.Xml.XmlDocument
    $document.PreserveWhitespace = $true
    $document.Load((Join-Path $sourceRoot $SourceName))

    $rootGroup = @(
        $document.DocumentElement.ChildNodes |
            Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element -and $_.LocalName -eq "g" }
    )[0]
    $elements = @(
        $rootGroup.ChildNodes |
            Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element }
    )
    $keep = [System.Collections.Generic.HashSet[int]]::new()
    foreach ($index in $KeepIndices) {
        if ($index -lt 0 -or $index -ge $elements.Count) {
            throw "$SourceName top-level index $index is outside 0..$($elements.Count - 1)."
        }
        [void]$keep.Add($index)
    }

    for ($index = $elements.Count - 1; $index -ge 0; $index -= 1) {
        if (-not $keep.Contains($index)) {
            [void]$rootGroup.RemoveChild($elements[$index])
        }
    }

    if ($Modify) {
        & $Modify $document $rootGroup
    }

    Prune-UnusedDefinitions -Document $document -VisibleRoot $rootGroup

    Save-SvgDocument -Document $document -Path (Join-Path $targetRoot $TargetName)
}

Export-Layer -SourcePattern "02_*.svg" `
    -TargetName "Trial-offer.svg" -KeepIndices @(122) -Modify {
        param($document, $rootGroup)
        $manager = New-Object System.Xml.XmlNamespaceManager($document.NameTable)
        $manager.AddNamespace("svg", $svgNamespace)
        $panelFilter = $document.SelectSingleNode("//svg:filter[starts-with(@id,'filter2_d_')]", $manager)
        if (-not $panelFilter) {
            throw "Reviewed trial-offer panel filter was not found."
        }
        $panelFilter.SetAttribute("x", "116")
        $panelFilter.SetAttribute("y", "148")
        $panelFilter.SetAttribute("width", "1696")
        $panelFilter.SetAttribute("height", "796")

        $panel = @($rootGroup.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })[0]
        $panelChildren = @($panel.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })
        $panelChildren[0].SetAttribute("x", "120")
        $panelChildren[0].SetAttribute("y", "150")
        $panelChildren[0].SetAttribute("width", "1680")
        $panelChildren[0].SetAttribute("height", "780")
        $panelChildren[0].SetAttribute("rx", "16")
        $panelChildren[1].SetAttribute("x", "120.5")
        $panelChildren[1].SetAttribute("y", "150.5")
        $panelChildren[1].SetAttribute("width", "1679")
        $panelChildren[1].SetAttribute("height", "779")
        $panelChildren[1].SetAttribute("rx", "15.5")
        $panelChildren[2].SetAttribute("transform", "translate(220 245) scale(1.75) translate(-404.41 -357.24)")
        $panelChildren[5].SetAttribute("x", "220")
        $panelChildren[5].SetAttribute("y", "480")
        $panelChildren[5].SetAttribute("width", "440")
        $panelChildren[5].SetAttribute("height", "230")
        $panelChildren[5].SetAttribute("rx", "12")
        $panelChildren[8].SetAttribute("x", "740")
        $panelChildren[8].SetAttribute("y", "480")
        $panelChildren[8].SetAttribute("width", "440")
        $panelChildren[8].SetAttribute("height", "230")
        $panelChildren[8].SetAttribute("rx", "12")
        $panelChildren[11].SetAttribute("x", "1260")
        $panelChildren[11].SetAttribute("y", "480")
        $panelChildren[11].SetAttribute("width", "440")
        $panelChildren[11].SetAttribute("height", "230")
        $panelChildren[11].SetAttribute("rx", "12")
        foreach ($index in 15, 14, 13, 12, 10, 9, 7, 6, 4, 3) {
            [void]$panel.RemoveChild($panelChildren[$index])
        }
    }

Export-Layer -SourcePattern "03_*.svg" `
    -TargetName "Trial-applying.svg" -KeepIndices @(122) -Modify {
        param($document, $rootGroup)
        $manager = New-Object System.Xml.XmlNamespaceManager($document.NameTable)
        $manager.AddNamespace("svg", $svgNamespace)
        $fixedProgress = $rootGroup.SelectSingleNode(
            ".//svg:rect[@width='487' and @height='4' and @fill='#64B5F6']",
            $manager
        )
        if (-not $fixedProgress) {
            throw "Reviewed trial-applying progress fill was not found."
        }
        [void]$fixedProgress.ParentNode.RemoveChild($fixedProgress)

        $panel = @($rootGroup.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })[0]
        $panelChildren = @($panel.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })
        $panelChildren[0].SetAttribute("x", "360")
        $panelChildren[0].SetAttribute("y", "220")
        $panelChildren[0].SetAttribute("width", "1200")
        $panelChildren[0].SetAttribute("height", "680")
        $panelChildren[1].SetAttribute("x", "360.5")
        $panelChildren[1].SetAttribute("y", "220.5")
        $panelChildren[1].SetAttribute("width", "1199")
        $panelChildren[1].SetAttribute("height", "679")
        $panelChildren[9].SetAttribute("width", "680")
        $panelChildren[9].SetAttribute("transform", "translate(620 800)")
        foreach ($index in 8, 7, 6, 5, 4, 3, 2) {
            [void]$panel.RemoveChild($panelChildren[$index])
        }
    }

Export-Layer -SourcePattern "03_*.svg" `
    -TargetName "Trial-applying-spinner.svg" -KeepIndices @(122) -Modify {
        param($document, $rootGroup)
        $panel = @($rootGroup.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })[0]
        $panelChildren = @($panel.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })
        $keep = [System.Collections.Generic.HashSet[int]]::new()
        foreach ($index in 3..6) {
            [void]$keep.Add($index)
        }
        for ($index = $panelChildren.Count - 1; $index -ge 0; $index -= 1) {
            if (-not $keep.Contains($index)) {
                [void]$panel.RemoveChild($panelChildren[$index])
            }
        }
    }

Export-Layer -SourcePattern "04_*.svg" `
    -TargetName "Trial-applied.svg" -KeepIndices @(122) -Modify {
        param($document, $rootGroup)
        $manager = New-Object System.Xml.XmlNamespaceManager($document.NameTable)
        $manager.AddNamespace("svg", $svgNamespace)
        $panelFilter = $document.SelectSingleNode("//svg:filter[starts-with(@id,'filter2_d_')]", $manager)
        if (-not $panelFilter) {
            throw "Reviewed trial-applied panel filter was not found."
        }
        $panelFilter.SetAttribute("x", "436")
        $panelFilter.SetAttribute("y", "78")
        $panelFilter.SetAttribute("width", "1056")
        $panelFilter.SetAttribute("height", "946")

        $panel = @($rootGroup.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })[0]
        $panelChildren = @($panel.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })
        $panelChildren[0].SetAttribute("x", "440")
        $panelChildren[0].SetAttribute("y", "80")
        $panelChildren[0].SetAttribute("width", "1040")
        $panelChildren[0].SetAttribute("height", "930")
        $panelChildren[1].SetAttribute("x", "440.5")
        $panelChildren[1].SetAttribute("y", "80.5")
        $panelChildren[1].SetAttribute("width", "1039")
        $panelChildren[1].SetAttribute("height", "929")
        $panelChildren[2].SetAttribute("y", "170")
        $panelChildren[3].SetAttribute("transform", "translate(0 -61)")
        $panelChildren[6].SetAttribute("d", "M586 430H1334C1342.84 430 1350 437.163 1350 446V549C1350 557.837 1342.84 565 1334 565H586C577.163 565 570 557.837 570 549V446C570 437.163 577.163 430 586 430Z")
        $panelChildren[11].SetAttribute("x", "570")
        $panelChildren[11].SetAttribute("y", "590")
        $panelChildren[11].SetAttribute("width", "780")
        $panelChildren[11].SetAttribute("height", "135")
        $panelChildren[11].SetAttribute("rx", "12")
        $panelChildren[11].RemoveAttribute("transform")
        $panelChildren[16].SetAttribute("d", "M586 750H1334C1342.84 750 1350 757.163 1350 766V869C1350 877.837 1342.84 885 1334 885H586C577.163 885 570 877.837 570 869V766C570 757.163 577.163 750 586 750Z")
        foreach ($index in 9, 10) {
            $panelChildren[$index].SetAttribute("transform", "translate(85 -14)")
        }
        foreach ($index in 14, 15) {
            $panelChildren[$index].SetAttribute("transform", "translate(85 21)")
        }
        foreach ($index in 19, 20) {
            $panelChildren[$index].SetAttribute("transform", "translate(85 56)")
        }
        foreach ($index in 21, 18, 17, 13, 12, 8, 7, 5, 4) {
            [void]$panel.RemoveChild($panelChildren[$index])
        }
    }

Export-Layer -SourcePattern "05_*.svg" `
    -TargetName "Trial-active.svg" -KeepIndices @(121) -Modify {
        param($document, $rootGroup)
        $card = @($rootGroup.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })[0]
        $cardChildren = @($card.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })
        $cardChildren[0].SetAttribute("width", "600")
        $cardChildren[0].SetAttribute("height", "430")
        $cardChildren[0].SetAttribute("transform", "translate(33 514)")
        $cardChildren[1].SetAttribute("width", "600")
        $cardChildren[1].SetAttribute("height", "430")
        $cardChildren[1].SetAttribute("transform", "translate(33 514)")
        foreach ($index in 9, 8, 7, 6, 5, 4, 3, 2) {
            [void]$card.RemoveChild($cardChildren[$index])
        }
    }

Export-Layer -SourcePattern "06_*.svg" `
    -TargetName "Driving-guidance.svg" -KeepIndices @(42, 43, 44)

Export-Layer -SourcePattern "06_*.svg" `
    -TargetName "Driving-summary.svg" -KeepIndices @(42)

Export-Layer -SourcePattern "07_STAGE_1" `
    -TargetName "Icjc-approach.svg" -KeepIndices @(43, 44) -Modify {
        param($document, $rootGroup)
        foreach ($group in @($rootGroup.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })) {
            $group.SetAttribute("transform", "translate(117 136) scale(1.1) translate(-117 -136)")
        }
    }

Export-Layer -SourcePattern "07_STAGE_2" `
    -TargetName "Icjc-entry.svg" -KeepIndices @(43, 44) -Modify {
        param($document, $rootGroup)
        foreach ($group in @($rootGroup.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })) {
            $group.SetAttribute("transform", "translate(117 136) scale(1.1) translate(-117 -136)")
        }
    }

Export-Layer -SourcePattern "07_STAGE_3" `
    -TargetName "Icjc-complete.svg" -KeepIndices @(43, 44, 45) -Modify {
        param($document, $rootGroup)
        $groups = @($rootGroup.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })
        foreach ($index in 0, 1) {
            $groups[$index].SetAttribute("transform", "translate(117 136) scale(1.1) translate(-117 -136)")
        }
    }

Export-Layer -SourcePattern "08_*.svg" `
    -TargetName "Ab-experimental-guidance.svg" -KeepIndices @(43, 44) -Modify {
        param($document, $rootGroup)
        foreach ($group in @($rootGroup.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })) {
            $group.SetAttribute("transform", "translate(117 136) scale(1.1) translate(-117 -136)")
        }
    }

Export-Layer -SourcePattern "07_SAFETY" `
    -TargetName "Following-distance.svg" -KeepIndices @(45, 46) -Modify {
        param($document, $rootGroup)
        foreach ($element in @($rootGroup.ChildNodes | Where-Object { $_.NodeType -eq [System.Xml.XmlNodeType]::Element })) {
            $element.SetAttribute("transform", "translate(1902 935) scale(1.1) translate(-1902 -935)")
        }
        $manager = New-Object System.Xml.XmlNamespaceManager($document.NameTable)
        $manager.AddNamespace("svg", $svgNamespace)
        $distancePath = $document.SelectSingleNode(
            "//svg:path[starts-with(@d,'M1764.32') and @fill='#FF5056']",
            $manager
        )
        if (-not $distancePath) {
            throw "Reviewed following-distance value path was not found."
        }
        [void]$distancePath.ParentNode.RemoveChild($distancePath)

        foreach ($pathPrefix in @("M1333.33", "M1315.46")) {
            $textPath = $document.SelectSingleNode(
                "//svg:path[starts-with(@d,'$pathPrefix')]",
                $manager
            )
            if (-not $textPath) {
                throw "Reviewed following-distance text path '$pathPrefix' was not found."
            }
            [void]$textPath.ParentNode.RemoveChild($textPath)
        }
    }

Write-Host "Prepared supplied scenario layers in $targetRoot"
