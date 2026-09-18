import type { DriftFindingDoc } from "@/models/DriftFinding";

function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function buildDriftXmlSpreadsheet(findings: DriftFindingDoc[]): string {
  const generated = new Date().toISOString();
  let rows = "";

  findings.forEach((f) => {
    let detailsString = "";
    if (f.details) {
      if (typeof f.details === 'string') {
        detailsString = f.details;
      } else {
        detailsString = JSON.stringify(f.details);
      }
    }
    
    rows += `
    <Row ss:Height="20">
      <Cell ss:StyleID="sDataBold"><Data ss:Type="String">${escapeXml(f.resourceExternalId)}</Data></Cell>
      <Cell ss:StyleID="sData"><Data ss:Type="String">${escapeXml(f.driftType)}</Data></Cell>
      <Cell ss:StyleID="sDataCenter"><Data ss:Type="String">${escapeXml(f.status)}</Data></Cell>
      <Cell ss:StyleID="sDataSmall"><Data ss:Type="String">${escapeXml(detailsString)}</Data></Cell>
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
  <Author>Panoptes</Author>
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
 </Styles>
 <Worksheet ss:Name="Drift Findings">
  <Table>
   <Column ss:Width="250"/>
   <Column ss:Width="120"/>
   <Column ss:Width="100"/>
   <Column ss:Width="400"/>
   <Column ss:Width="120"/>
   
   <Row ss:Height="30">
    <Cell ss:MergeAcross="4" ss:StyleID="sBanner"><Data ss:Type="String">Panoptes IaC Drift Export</Data></Cell>
   </Row>
   
   <Row ss:Height="22">
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Resource ID</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Drift Type</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Status</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Details</Data></Cell>
    <Cell ss:StyleID="sHeader"><Data ss:Type="String">Detected At</Data></Cell>
   </Row>
   ${rows}
  </Table>
 </Worksheet>
</Workbook>`;
}
