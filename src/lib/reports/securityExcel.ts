import type { SecurityFindingDoc } from "@/models/SecurityFinding";

function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function buildSecurityXmlSpreadsheet(findings: SecurityFindingDoc[]): string {
  const generated = new Date().toISOString();
  let rows = "";

  findings.forEach((f) => {
    const sevStyle = f.severity === "critical" ? "sSevCrit" : f.severity === "high" ? "sSevHigh" : f.severity === "medium" ? "sSevMed" : "sSevLow";
    
    rows += `
    <Row ss:Height="20">
      <Cell ss:StyleID="sDataBold"><Data ss:Type="String">${escapeXml(f.resourceExternalId)}</Data></Cell>
      <Cell ss:StyleID="sData"><Data ss:Type="String">${escapeXml(f.provider.toUpperCase())}</Data></Cell>
      <Cell ss:StyleID="${sevStyle}"><Data ss:Type="String">${escapeXml(f.severity.toUpperCase())}</Data></Cell>
      <Cell ss:StyleID="sData"><Data ss:Type="String">${escapeXml(f.findingType)}</Data></Cell>
      <Cell ss:StyleID="sDataCenter"><Data ss:Type="String">${escapeXml(f.status)}</Data></Cell>
      <Cell ss:StyleID="sDataSmall"><Data ss:Type="String">${escapeXml(f.description)}</Data></Cell>
      <Cell ss:StyleID="sDataSmall"><Data ss:Type="String">${escapeXml(f.recommendation)}</Data></Cell>
      <Cell ss:StyleID="sData"><Data ss:Type="String">${escapeXml(new Date(f.detectedAt || Date.now()).toLocaleDateString())}</Data></Cell>
    </Row>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <DocumentProperties xmlns="urn:schemas-microsoft-com:office:office">
  <Author>Panoptes Security</Author>
  <Created>${generated}</Created>
 </DocumentProperties>
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="11" ss:Color="#1F2937"/>
  </Style>
  <!-- Banner Title -->
  <Style ss:ID="sBanner">
   <Alignment ss:Horizontal="Left" ss:Vertical="Center" ss:Indent="1"/>
   <Font ss:FontName="Calibri" ss:Size="16" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#1E2A44" ss:Pattern="Solid"/>
  </Style>
  <!-- Table Column Header -->
  <Style ss:ID="sHeader">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10.5" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#1E2A44" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#F0B429"/>
   </Borders>
  </Style>
  <!-- Data Styles -->
  <Style ss:ID="sData">
   <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#1F2937"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <Style ss:ID="sDataBold">
   <Font ss:FontName="Calibri" ss:Size="10.5" ss:Bold="1" ss:Color="#1E2A44"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <Style ss:ID="sDataCenter">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#1F2937"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <Style ss:ID="sDataSmall">
   <Alignment ss:Vertical="Top" ss:WrapText="1"/>
   <Font ss:FontName="Calibri" ss:Size="9" ss:Color="#6B7280"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <!-- Severity Tags -->
  <Style ss:ID="sSevCrit">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#991B1B"/>
   <Interior ss:Color="#FEE2E2" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <Style ss:ID="sSevHigh">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#DC2626"/>
   <Interior ss:Color="#FEE2E2" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <Style ss:ID="sSevMed">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#D97706"/>
   <Interior ss:Color="#FEF3C7" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
  <Style ss:ID="sSevLow">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#059669"/>
   <Interior ss:Color="#D1FAE5" ss:Pattern="Solid"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
    <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D5DCE8"/>
   </Borders>
  </Style>
 </Styles>
 <Worksheet ss:Name="Security Findings">
  <Table>
   <Column ss:Width="200"/>
   <Column ss:Width="80"/>
   <Column ss:Width="80"/>
   <Column ss:Width="120"/>
   <Column ss:Width="80"/>
   <Column ss:Width="300"/>
   <Column ss:Width="300"/>
   <Column ss:Width="100"/>
   
   <Row ss:Height="30">
    <Cell ss:MergeAcross="7" ss:StyleID="sBanner"><Data ss:Type="String">Panoptes Security Export</Data></Cell>
   </Row>
   
   <Row ss:Height="22">
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Resource ID</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Provider</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Severity</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Type</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Status</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Description</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Recommendation</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Detected At</Data></Cell>
   </Row>
   ${rows}
  </Table>
 </Worksheet>
</Workbook>`;
}
