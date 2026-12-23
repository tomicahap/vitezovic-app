"use client"

import React from "react"
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"

const PIE_COLORS = ["#1E3A5F", "#CEA369", "#0288D1", "#7C2D12", "#64748b"]

export function MonthlyVisitsChart({
  data,
}: {
  data: Array<{ label: string; visits: number; uniqueVisitors: number; sessions: number }>
}) {
  return (
    <div className="w-full h-[280px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E8E4DE" />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#475569" }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#475569" }} />
          <Tooltip
            contentStyle={{
              backgroundColor: "#FFFFFF",
              borderColor: "#CEA369",
              borderRadius: "10px",
              fontSize: "12px",
            }}
          />
          <Legend wrapperStyle={{ fontSize: "12px" }} />
          <Bar dataKey="visits" name="Ukupno posjeta" fill="#1E3A5F" radius={[4, 4, 0, 0]} />
          <Bar dataKey="uniqueVisitors" name="Jedinstveni posjetitelji" fill="#CEA369" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function DailyTrendChart({
  data,
}: {
  data: Array<{ label: string; visits: number; uniqueVisitors: number }>
}) {
  return (
    <div className="w-full h-[260px]">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E8E4DE" />
          <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#475569" }} minTickGap={18} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#475569" }} />
          <Tooltip
            contentStyle={{
              backgroundColor: "#FFFFFF",
              borderColor: "#CEA369",
              borderRadius: "10px",
              fontSize: "12px",
            }}
          />
          <Legend wrapperStyle={{ fontSize: "12px" }} />
          <Area
            type="monotone"
            dataKey="visits"
            name="Posjeti"
            stroke="#1E3A5F"
            fill="#1E3A5F"
            fillOpacity={0.18}
            strokeWidth={2}
          />
          <Area
            type="monotone"
            dataKey="uniqueVisitors"
            name="Jedinstveni"
            stroke="#D97706"
            fill="#CEA369"
            fillOpacity={0.22}
            strokeWidth={2}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

export function DevicesPieChart({
  data,
}: {
  data: Array<{ name: string; count: number; pct: number }>
}) {
  if (!data || data.length === 0) {
    return <p className="text-xs text-muted-foreground py-8 text-center">Još nema podataka o uređajima.</p>
  }
  return (
    <div className="w-full h-[240px]">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="count" nameKey="name" cx="50%" cy="50%" outerRadius={78} label>
            {data.map((_, i) => (
              <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: "12px" }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  )
}

export function HourlyVisitsChart({
  data,
}: {
  data: Array<{ hour: string; count: number }>
}) {
  return (
    <div className="w-full h-[220px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E8E4DE" />
          <XAxis dataKey="hour" tick={{ fontSize: 10, fill: "#475569" }} interval={1} />
          <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#475569" }} />
          <Tooltip />
          <Bar dataKey="count" name="Posjeti" fill="#0288D1" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function SimpleBarSeriesChart({
  data,
  dataKey = "count",
  labelKey = "label",
  color = "#1E3A5F",
  seriesName = "Broj",
}: {
  data: Array<Record<string, any>>
  dataKey?: string
  labelKey?: string
  color?: string
  seriesName?: string
}) {
  if (!data || data.length === 0) {
    return <p className="text-xs text-muted-foreground py-6 text-center">Nema dovoljno podataka za grafikon.</p>
  }
  return (
    <div className="w-full h-[230px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 10, left: -14, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E8E4DE" />
          <XAxis dataKey={labelKey} tick={{ fontSize: 10, fill: "#475569" }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#475569" }} />
          <Tooltip />
          <Bar dataKey={dataKey} name={seriesName} fill={color} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
