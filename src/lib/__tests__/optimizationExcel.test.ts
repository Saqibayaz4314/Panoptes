/**
 * Optimization Excel / XML report generator tests — Mongo-free vitest suite.
 */

import { describe, expect, it } from "vitest";
import {
  buildOptimizationXmlSpreadsheet,
  buildOptimizationXmlBlob,
  buildOptimizationExcelBlob,
  type OptimizationSummaryInput,
  type OptimizationRecommendationItem,
} from "@/lib/reports/optimizationExcel";

const mockSummary: OptimizationSummaryInput = {
  totalPotentialSavings: 850.5,
  openRecommendations: 3,
  byType: {
    idle_resource: { count: 1, savings: 350 },
    right_size: { count: 2, savings: 500.5 },
    tag_compliance: { count: 0, savings: 0 },
  },
  bySeverity: {
    high: 1,
    medium: 2,
    low: 0,
  },
  byStatus: {
    open: 3,
    dismissed: 0,
    implemented: 0,
    resolved: 0,
  },
  tagCompliance: {
    totalResources: 10,
    compliantResources: 8,
    compliancePercent: 80,
    byProvider: {
      aws: { total: 5, compliant: 4, percent: 80 },
      gcp: { total: 3, compliant: 3, percent: 100 },
      azure: { total: 2, compliant: 1, percent: 50 },
    },
  },
  forecast: {
    historical: [
      { month: "2026-05", total: 4000 },
      { month: "2026-06", total: 4200 },
      { month: "2026-07", total: 4300 },
    ],
    forecast: [
      { month: "2026-08", predicted: 4450 },
      { month: "2026-09", predicted: 4600 },
    ],
    trend: "increasing",
    confidence: 0.95,
    monthlyChange: 150,
  },
};

const mockItems: OptimizationRecommendationItem[] = [
  {
    id: "rec-1",
    type: "idle_resource",
    severity: "high",
    status: "open",
    title: "VM web-1 is idle",
    description: "No network traffic or state changes for 14 days",
    estimatedMonthlySavings: 350,
    resourceName: "web-1",
    provider: "aws",
    region: "us-east-1",
  },
  {
    id: "rec-2",
    type: "right_size",
    severity: "medium",
    status: "open",
    title: "Downsize db-replica from m5.2xlarge to m5.xlarge",
    description: "Average CPU below 8%",
    estimatedMonthlySavings: 250.25,
    resourceName: "db-replica",
    provider: "gcp",
    region: "us-central1",
  },
  {
    id: "rec-3",
    type: "right_size",
    severity: "medium",
    status: "open",
    title: "Downsize cache-worker from Standard_D4s_v5 to Standard_D2s_v5",
    description: "Memory utilization steady at 18%",
    estimatedMonthlySavings: 250.25,
    resourceName: "cache-worker",
    provider: "azure",
    region: "eastus",
  },
];

describe("optimizationExcel", () => {
  describe("buildOptimizationXmlSpreadsheet", () => {
    it("generates valid XML Spreadsheet 2003 with VIP styles", () => {
      const xml = buildOptimizationXmlSpreadsheet(mockSummary, mockItems);

      // Verify XML header & namespaces
      expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
      expect(xml).toContain('<?mso-application progid="Excel.Sheet"?>');
      expect(xml).toContain('xmlns="urn:schemas-microsoft-com:office:spreadsheet"');

      // Verify VIP styles exist
      expect(xml).toContain('ss:ID="sBanner"');
      expect(xml).toContain('ss:ID="sSection"');
      expect(xml).toContain('ss:ID="sHeader"');
      expect(xml).toContain('ss:ID="sSevHigh"');
      expect(xml).toContain('ss:ID="sSevMed"');
      expect(xml).toContain('ss:ID="sCurrencyGood"');

      // Verify brand colors
      expect(xml).toContain("#1E2A44"); // Navy
      expect(xml).toContain("#F0B429"); // Amber
      expect(xml).toContain("#DC2626"); // High severity Red

      // Verify data rows & items
      expect(xml).toContain("web-1");
      expect(xml).toContain("db-replica");
      expect(xml).toContain("cache-worker");
      expect(xml).toContain("350");
      expect(xml).toContain("Total Savings Potential");
    });

    it("handles empty items array safely", () => {
      const xml = buildOptimizationXmlSpreadsheet(mockSummary, []);
      expect(xml).toContain("0 findings");
      expect(xml).toContain("<Data ss:Type=\"Number\">0</Data>");
    });
  });

  describe("buildOptimizationXmlBlob", () => {
    it("returns an XML Blob with correct mime type", () => {
      const blob = buildOptimizationXmlBlob(mockSummary, mockItems);
      expect(blob).toBeInstanceOf(Blob);
      expect(blob.type).toBe("application/vnd.ms-excel;charset=utf-8");
      expect(blob.size).toBeGreaterThan(500);
    });
  });

  describe("buildOptimizationExcelBlob", () => {
    it("produces a valid .xlsx Blob via ExcelJS", async () => {
      const blob = await buildOptimizationExcelBlob(mockSummary, mockItems);
      expect(blob).toBeInstanceOf(Blob);
      expect(blob.type).toBe(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      expect(blob.size).toBeGreaterThan(1000);
    }, 60000);
  });
});
