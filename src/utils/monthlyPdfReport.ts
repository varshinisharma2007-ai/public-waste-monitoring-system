import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { MonthlyAdminReport } from '../types';

function getLastTableY(doc: jsPDF, fallbackY: number): number {
  const lastTable = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
  return lastTable?.finalY ?? fallbackY;
}

export function buildMonthlyPerformancePdf(report: MonthlyAdminReport): {
  doc: jsPDF;
  fileName: string;
} {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  doc.setFillColor(5, 150, 105);
  doc.rect(0, 0, pageWidth, 34, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('SmartWaste AI — Monthly Operational & Bin Efficiency Report', margin, 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Reporting Period: ${report.monthLabel} (${report.month})`, margin, 22);
  doc.text(
    `Generated: ${new Date(report.generatedAt).toLocaleString()}   |   Administrator: ${report.generatedBy}`,
    margin,
    28
  );

  let cursorY = 42;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('1. Executive Operational Summary (Database Verified)', margin, cursorY);
  cursorY += 4;

  const s = report.summary;
  const kpiCards = [
    {
      label: 'Collections Completed',
      value: `${s.completedBinTasks + s.completedComplaints} / ${s.totalBinTasks + s.totalComplaints}`,
      sub: `${s.combinedCompletionRate}% overall completion rate`,
    },
    {
      label: 'Avg Bin Turnaround',
      value: s.avgBinTurnaroundMinutes !== null ? `${s.avgBinTurnaroundMinutes} min` : 'No completed bins',
      sub:
        s.avgBinDispatchMinutes !== null
          ? `Avg worker accept: ${s.avgBinDispatchMinutes} min`
          : 'Assignment to verification complete',
    },
    {
      label: 'Fleet Avg Bin Fill',
      value: `${s.fleetAvgFillPercentage}%`,
      sub: `Across ${s.totalBins} registered smart bins`,
    },
    {
      label: 'Capacity & Sensor Alerts',
      value: `${s.totalAlerts} alerts`,
      sub: `${s.criticalAlerts} Critical (100%) | ${s.almostFullAlerts} Almost Full`,
    },
    {
      label: 'Alert Resolution Rate',
      value: `${s.alertResolutionRate}%`,
      sub: `${s.resolvedAlerts} of ${s.totalAlerts} alerts closed`,
    },
    {
      label: 'AI Scans & Telemetry',
      value: `${s.totalScans} scans`,
      sub: `${s.totalReadingsRecorded} verified bin capacity readings`,
    },
  ];

  const cardGap = 4;
  const cardWidth = (contentWidth - cardGap * 2) / 3;
  const cardHeight = 20;

  kpiCards.forEach((card, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = margin + col * (cardWidth + cardGap);
    const y = cursorY + row * (cardHeight + cardGap);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, cardWidth, cardHeight, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label.toUpperCase(), x + 3, y + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(card.value, x + 3, y + 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(card.sub, x + 3, y + 17.2, { maxWidth: cardWidth - 6 });
  });

  cursorY += cardHeight * 2 + cardGap + 8;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Registered Bin Usage Efficiency & Telemetry', margin, cursorY);

  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontSize: 8,
      fontStyle: 'bold',
    },
    bodyStyles: {
      fontSize: 7.5,
      textColor: [30, 41, 59],
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    head: [
      [
        'Bin ID',
        'Location & Category',
        'Capacity & Source',
        'Alerts (80% / 100%)',
        'Verified Cycles',
        'Efficiency',
      ],
    ],
    body: report.binEfficiency.length
      ? report.binEfficiency.map((b) => [
          b.binId,
          `${b.location}\n(${b.category})`,
          `${b.currentFillPercentage}% (${b.capacitySource})`,
          `${b.almostFullAlerts} / ${b.criticalAlerts}`,
          `${b.collectionsCompleted} / ${b.collectionsTriggered}`,
          `${b.efficiencyScore}/100 (${b.efficiencyRating})`,
        ])
      : [['—', 'No registered bins yet', '—', '—', '—', '—']],
  });

  cursorY = getLastTableY(doc, cursorY + 30) + 9;
  if (cursorY > pageHeight - 60) {
    doc.addPage();
    cursorY = 18;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('3. Waste Stream Breakdown (Database)', margin, cursorY);

  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: {
      fillColor: [5, 150, 105],
      textColor: [255, 255, 255],
      fontSize: 8,
      fontStyle: 'bold',
    },
    bodyStyles: {
      fontSize: 8,
      textColor: [30, 41, 59],
    },
    head: [
      [
        'Waste Category',
        'AI Scans',
        'Complaints Done',
        'Bin Tasks Done',
        'Alerts',
        'SLA Rate',
      ],
    ],
    body: report.categoryBreakdown.map((c) => [
      c.category,
      String(c.scansCount),
      `${c.completedComplaints} / ${c.complaintsCount}`,
      `${c.binTasksCompleted} / ${c.binTasksTriggered}`,
      String(c.alertsCount),
      `${c.completionRate}%`,
    ]),
  });

  cursorY = getLastTableY(doc, cursorY + 30) + 9;
  if (cursorY > pageHeight - 70) {
    doc.addPage();
    cursorY = 18;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('4. Collection Worker Performance', margin, cursorY);

  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [255, 255, 255],
      fontSize: 8,
    },
    bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
    head: [
      ['Worker', 'Assigned Zone', 'Status', 'Bins Verified', 'Complaints Done', 'Avg Turnaround'],
    ],
    body: report.collectorPerformance.length
      ? report.collectorPerformance.map((col) => [
          col.fullName,
          col.assignedZone,
          col.isAvailable ? 'Available' : 'Busy',
          `${col.binTasksCompleted} / ${col.binTasksAssigned}`,
          `${col.complaintsCompleted} / ${col.complaintsAssigned}`,
          col.avgTurnaroundMinutes !== null ? `${col.avgTurnaroundMinutes} min` : '—',
        ])
      : [['—', 'No registered collection workers yet', '—', '—', '—', '—']],
  });

  if (report.recentCompletedCollections.length > 0) {
    cursorY = getLastTableY(doc, cursorY + 25) + 9;
    if (cursorY > pageHeight - 55) {
      doc.addPage();
      cursorY = 18;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text('5. Verified Bin Collection History Log', margin, cursorY);

    autoTable(doc, {
      startY: cursorY + 3,
      margin: { left: margin, right: margin },
      theme: 'striped',
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontSize: 7.5,
      },
      bodyStyles: { fontSize: 7.2, textColor: [30, 41, 59] },
      head: [['Bin ID', 'Location', 'Worker', 'Completed At', 'Remaining Cap', 'Remarks']],
      body: report.recentCompletedCollections.map((item) => [
        item.binId,
        item.location,
        item.collectorName,
        item.completedAt ? new Date(item.completedAt).toLocaleString() : '—',
        item.actualRemainingCapacity !== null ? `${item.actualRemainingCapacity}%` : '—',
        item.completionNotes || 'Verified complete',
      ]),
    });
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `SmartWaste AI Operations Report • ${report.monthLabel} • Verified Database Summary`,
      margin,
      pageHeight - 7
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 7, { align: 'right' });
  }

  return {
    doc,
    fileName: `SmartWaste-AI-Monthly-Report-${report.month}.pdf`,
  };
}

export function downloadMonthlyPerformancePdf(report: MonthlyAdminReport): string {
  const { doc, fileName } = buildMonthlyPerformancePdf(report);
  doc.save(fileName);
  return fileName;
}
