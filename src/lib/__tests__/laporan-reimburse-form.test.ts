// @vitest-environment happy-dom
import { createElement, useState, act } from "react";
import { createRoot } from "react-dom/client";
import { expect,it,vi } from "vitest";
import { ReimburseForm } from "@/app/(app)/laporan/proyeksi/reimburse-form";
import type { ReimburseMitra } from "../laporan-reimburse";
it("allows adding and removing draft rows, and explicitly marking an existing operating cost",async()=>{
 vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
 const host=document.createElement("div");document.body.append(host);const root=createRoot(host);
 function Harness(){const [rows,setRows]=useState<ReimburseMitra[]>([]);return createElement(ReimburseForm,{rows,onChange:setRows,kategori:["Biaya Gas"],transfer:[{keterangan:"Bagi hasil",atas_nama:"Mitra",jumlah:1000,bank:null,no_rekening:null}],bulan:"2026-11"});}
 try{
  await act(async()=>{root.render(createElement(Harness));});
  const add=[...host.querySelectorAll("button")].find((b)=>b.textContent?.includes("Tambah"))!;
  await act(async()=>add.click());
  expect(host.querySelectorAll("fieldset")).toHaveLength(1);
  expect(host.querySelector('select')?.value).toBe("");
  expect((host.querySelectorAll('select')[1] as HTMLSelectElement).value).toBe("transfer:1");
  expect(host.querySelector('input[type="date"]')?.getAttribute("max")).toBe("2026-11-30");
  await act(async()=>{(host.querySelector('input[type="checkbox"]') as HTMLInputElement).click();});
  expect(host.textContent).toContain("Biaya tidak ditambahkan lagi");
  const remove=[...host.querySelectorAll("button")].find((b)=>b.textContent==="Hapus baris")!;
  await act(async()=>remove.click());expect(host.querySelectorAll("fieldset")).toHaveLength(0);
 }finally{await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
