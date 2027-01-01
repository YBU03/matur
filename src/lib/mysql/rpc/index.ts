// Dispatcher RPC pengganti supabase.rpc(nama, argumen): cek hak EXECUTE (sama dengan GRANT PostgreSQL),
// lalu panggil port TypeScript. Argumen bernama persis seperti di PostgreSQL (p_outlet, p_uid, …).
import { readFileSync } from "node:fs";
import path from "node:path";
import { GalatRpc, type Konteks } from "./dasar";
import * as P from "./pengguna";
import * as J from "./penjualan";
import * as C from "./pos-checkout";
import * as A from "./pos-akses";
import * as T from "./titipan";
import * as L from "./laporan-mitra";
import * as S from "./pengaturan-pos";
import * as K from "./kas";
import * as TR from "./transaksi";
import * as RK from "./rekonsiliasi";
import * as PN from "./pantau";
import * as SH from "./pos-shift";
import * as PY from "./proyek";
import * as PT from "./pos-tim";
import * as GJ from "./gaji";
import * as SP from "./pos-shift-proses";
import * as PP from "./pos-panel";
import * as PB from "./promo-baca";
import * as PW from "./promo-tulis";
import * as KP from "./koreksi-penjualan";
import * as TB from "./titipan-baca";
import * as TW from "./titipan-tulis";
import * as SO from "./stok-outlet";
import * as SK from "./stok-kelola";
import * as MR from "./menu-resep";
import * as GD from "./gudang";
import * as OS from "./operasional-stok";
import * as AS from "./analisis-stok";
import * as AD from "./akunting-dasar";
import * as AH from "./akunting-harian";
import * as JM from "./jadwal-marketing";
import * as LL from "./laporan-lanjut";
import * as LP from "./laporan-proyeksi";
import * as HR from "./hrd";
import * as HJ from "./hrd-jadwal";
import { jalankanTunda } from "./tulis";
import * as RT from "./retensi";
import * as IG from "./integrasi";
import { ambilTopik, buangTopik, terbitkan } from "../siaran";
import * as GF from "./gaji-final";
import * as PL from "./proyek-lanjut";
import * as PG_ from "./pengaturan";
import * as LN from "./lain";
import * as SM from "./simulasi";
import * as TP from "./terlewat-pos";
import * as TT from "./terlewat-pos-tim";
import * as TG from "./terlewat-gudang";
import * as LO from "./laporan-operasional";

type Args = Record<string, unknown>;
type Port = (k: Konteks, a: Args) => Promise<unknown>;

/** Daftar port yang sudah lulus uji pembanding. */
export const REGISTRI: Record<string, Port> = {
  // M1
  profil_kurang: (k, a) => J.profilKurang(k, a as { p_uid: string }),
  akun_tanpa_karyawan: (k) => P.akunTanpaKaryawan(k),
  info_akun_karyawan: (k) => P.infoAkunKaryawan(k),
  daftar_profil_karyawan: (k) => P.daftarProfilKaryawan(k),
  ubah_profil: (k, a) => P.ubahProfil(k, a as never),
  simpan_profil_karyawan: (k, a) => P.simpanProfilKaryawan(k, a as never),
  edit_profil_admin: (k, a) => P.editProfilAdmin(k, a as never),
  setujui_staf: (k, a) => P.setujuiStaf(k, a as never),
  atur_void_pin: (k, a) => P.aturVoidPin(k, a as never),
  atur_pos_pin: (k, a) => P.aturPosPin(k, a as never),
  atur_pin: (k, a) => P.aturPin(k, a as never),
  lihat_pos_pin: (k, a) => P.lihatPosPin(k, a as never),
  atur_password: (k, a) => P.aturPassword(k, a as never),
  hubungkan_akun_karyawan: (k, a) => P.hubungkanAkunKaryawan(k, a as never),
  edit_penugasan_pengguna: (k, a) => P.editPenugasanPengguna(k, a as never),
  hapus_pengguna: (k, a) => P.hapusPengguna(k, a as never),
  buat_pengguna: (k, a) => P.buatPengguna(k, a as never),
  daftar_akun: (k, a) => P.daftarAkun(k, a as never),
  setujui_pengguna: (k, a) => P.setujuiPengguna(k, a as never),
  masuk_pos_outlet: (k, a) => A.masukPosOutlet(k, a as never),
  lapor_perangkat_pos: (k, a) => A.laporPerangkatPos(k, a as never),
  cek_pin_alur_shift: (k, a) => A.cekPinAlurShift(k, a as never),
  lihat_pin_alur_shift: (k, a) => A.lihatPinAlurShift(k, a as never),
  simpan_pin_alur_shift_lama: (k, a) => A.simpanPinAlurShiftLama(k, a as never),
  mulai_shift_pin: () => A.mulaiShiftPin(),
  tutup_shift_pin: () => A.tutupShiftPin(),
  otorisasi_pin_pos: (k, a) => A.otorisasiPinPos(k, a as never),
  ubah_titipan_masuk: (k, a) => T.ubahTitipanMasuk(k, a as never),
  hapus_titipan_masuk: (k, a) => T.hapusTitipanMasuk(k, a as never),
  setujui_laporan_mitra: (k, a) => L.setujuiLaporanMitra(k, a as never),
  // M2
  proses_alur_shift_pos: (k, a) => SP.prosesAlurShiftPos(k, a as never),
  laporan_alur_shift_pos: (k, a) => SP.laporanAlurShiftPos(k, a as never),
  simpan_draft_gaji: (k, a) => GJ.simpanDraftGaji(k, a as never),
  daftar_promo: (k, a) => PB.daftarPromo(k, a as never),
  laporan_promo: (k, a) => PB.laporanPromo(k, a as never),
  laporan_subsidi: (k, a) => PB.laporanSubsidi(k, a as never),
  promo_mitra: (k, a) => PB.promoMitra(k, a as never),
  performa_promo: (k, a) => PB.performaPromo(k, a as never),
  katalog_promo_marketing: (k) => PB.katalogPromoMarketing(k),
  simpan_promo: (k, a) => PW.simpanPromo(k, a as never),
  arsip_promo: (k, a) => PW.arsipPromo(k, a as never),
  pesan_promo: (k, a) => PW.pesanPromo(k, a as never),
  lepas_promo_tercatat: (k, a) => PW.lepasPromoTercatat(k, a as never),
  panel_pos_admin: (k) => PP.panelPosAdmin(k),
  buka_pos_tim: (k, a) => PT.bukaPosTim(k, a as never),
  void_pos_langsung: (k, a) => PT.voidPosLangsung(k, a as never),
  draft_pos_tim: (k, a) => PT.draftPosTim(k, a as never),
  bayar_belanja_proyek: (k, a) => PY.bayarBelanjaProyek(k, a as never),
  ajukan_progres: (k, a) => PL.ajukanProgres(k, a as never),
  periksa_progres: (k, a) => PL.periksaProgres(k, a as never),
  selesaikan_proyek: (k, a) => PL.selesaikanProyek(k, a as never),
  simpan_urutan_timeline: (k, a) => PL.simpanUrutanTimeline(k, a as never),
  simpan_belanja_proyek: (k, a) => PL.simpanBelanjaProyek(k, a as never),
  batalkan_belanja_proyek: (k, a) => PL.batalkanBelanjaProyek(k, a as never),
  hapus_belanja_proyek: (k, a) => PL.hapusBelanjaProyek(k, a as never),
  atur_maintenance: (k, a) => PG_.aturMaintenance(k, a as never),
  status_maintenance: (k) => PG_.statusMaintenance(k),
  atur_mode_hemat: (k, a) => PG_.aturModeHemat(k, a as never),
  setelan_mode_hemat: (k) => PG_.setelanModeHemat(k),
  atur_skema_outlet: (k, a) => PG_.aturSkemaOutlet(k, a as never),
  sidik_dashboard: (k) => PG_.sidikDashboard(k),
  catat_waste: (k, a) => LN.catatWaste(k, a as never),
  simpan_lembar_bantu: (k, a) => LN.simpanLembarBantu(k, a as never),
  ubah_status_pesanan: (k, a) => LN.ubahStatusPesanan(k, a as never),
  terima_pembelian: (k, a) => LN.terimaPembelian(k, a as never),
  izinkan_diskon: (k, a) => LN.izinkanDiskon(k, a as never),
  daftar_barang_aksi: (k, a) => LN.daftarBarangAksi(k, a as never),
  qris_demo_pos: (k, a) => LN.qrisDemoPos(k, a as never),
  qris_demo_publik: (k, a) => LN.qrisDemoPublik(k, a as never),
  hapus_langganan_mati: (k, a) => LN.hapusLanggananMati(k, a as never),
  isi_data_simulasi: (k, a) => SM.isiDataSimulasi(k, a as never),
  hapus_data_simulasi: (k, a) => SM.hapusDataSimulasi(k, a as never),
  koreksi_bayar_belanja_proyek: (k, a) => PY.koreksiBayarBelanjaProyek(k, a as never),
  panel_alur_shift_pos: (k) => SH.panelAlurShiftPos(k),
  status_pos_tim: (k, a) => SH.statusPosTim(k, a as never),
  riwayat_alur_shift_pos: (k, a) => SH.riwayatAlurShiftPos(k, a as never),
  tutup_kas_outlet: (k, a) => SH.tutupKasOutlet(k, a as never),
  pantau_pos: (k, a) => PN.pantauPos(k, a as never),
  pantau_pos_periode: (k, a) => PN.pantauPosPeriode(k, a as never),
  rekap_setoran: (k, a) => PN.rekapSetoran(k, a as never),
  verifikasi_transaksi_harian: (k, a) => RK.verifikasiTransaksiHarian(k, a as never),
  periksa_rekonsiliasi_kas: (k, a) => RK.periksaRekonsiliasiKas(k, a as never),
  koreksi_rekonsiliasi_kas: (k, a) => RK.koreksiRekonsiliasiKas(k, a as never),
  revisi_aktual_kas: (k, a) => RK.revisiAktualKas(k, a as never),
  rincian_koreksi_penjualan: (k, a) => RK.rincianKoreksiPenjualan(k, a as never),
  simpan_koreksi_penjualan: (k, a) => KP.simpanKoreksiPenjualan(k, a as never),
  void_transaksi: (k, a) => TR.voidTransaksi(k, a as never),
  hapus_transaksi: (k, a) => TR.hapusTransaksi(k, a as never),
  pulihkan_transaksi: (k, a) => TR.pulihkanTransaksi(k, a as never),
  koreksi_transaksi: (k, a) => TR.koreksiTransaksi(k, a as never),
  data_void: (k, a) => TR.dataVoid(k, a as never),
  tutup_kas_tertinggal: (k, a) => K.tutupKasTertinggal(k, a as never),
  hitung_kas_otomatis: (k, a) => K.hitungKasOtomatis(k, a as never),
  ringkasan_kasbon: (k, a) => K.ringkasanKasbon(k, a as never),
  ringkasan_tim_karyawan: (k, a) => K.ringkasanTimKaryawan(k, a as never),
  ringkasan_kas_tim: (k, a) => K.ringkasanKasTim(k, a as never),
  kas_tertinggal: (k) => K.kasTertinggal(k),
  riwayat_kas_otomatis: (k) => K.riwayatKasOtomatis(k),
  rekap_produk_pos: (k, a) => K.rekapProdukPos(k, a as never),
  hak_pembayaran_laporan: (k, a) => K.hakPembayaranLaporan(k, a as never),
  cadangkan_draft_so: (k, a) => K.cadangkanDraftSo(k, a as never),
  buka_sesi_kas: () => K.bukaSesiKas(),
  tutup_sesi_kas: () => K.tutupSesiKas(),
  atur_alur_shift_pos: (k, a) => S.aturAlurShiftPos(k, a as never),
  atur_modal_pos: (k, a) => S.aturModalPos(k, a as never),
  atur_posisi_jadwal: (k, a) => S.aturPosisiJadwal(k, a as never),
  atur_posisi_outlet: (k, a) => S.aturPosisiOutlet(k, a as never),
  atur_qris_integrasi: (k, a) => S.aturQrisIntegrasi(k, a as never),
  atur_struk_outlet: (k, a) => S.aturStrukOutlet(k, a as never),
  atur_tampil_dashboard_pos: (k, a) => S.aturTampilDashboardPos(k, a as never),
  atur_testing_pos: () => S.aturTestingPos(),
  status_testing_pos: () => S.statusTestingPos(),
  simpan_akses_pos_outlet: (k, a) => S.simpanAksesPosOutlet(k, a as never),
  hapus_akses_pos_outlet: (k, a) => S.hapusAksesPosOutlet(k, a as never),
  lihat_sandi_pos_outlet: (k, a) => S.lihatSandiPosOutlet(k, a as never),
  simpan_sandi_pos_lama: (k, a) => S.simpanSandiPosLama(k, a as never),
  omzet_hari_ini: (k, a) => J.omzetHariIni(k, a as never, new Date()),
  ringkasan_penjualan: (k, a) => J.ringkasanPenjualan(k, a as never),
  buat_transaksi: (k, a) => C.buatTransaksi({ ...k, sekarang: new Date() }, a.p as Args),
  // ---- M3 titipan ----
  stok_titipan: (k, a) => TB.stokTitipan(k, a as never),
  rekap_titipan: (k, a) => TB.rekapTitipan(k, a as never),
  rekap_titipan_barang: (k, a) => TB.rekapTitipanBarang(k, a as never),
  rekap_titipan_rentang: (k, a) => TB.rekapTitipanRentang(k, a as never),
  pergerakan_titipan_harian: (k, a) => TB.pergerakanTitipanHarian(k, a as never),
  simpan_barang_titipan: (k, a) => TW.simpanBarangTitipan(k, a as never),
  hapus_barang_titipan: (k, a) => TW.hapusBarangTitipan(k, a as never),
  simpan_isi_titipan: (k, a) => TW.simpanIsiTitipan(k, a as never),
  jadikan_titipan: (k, a) => TW.jadikanTitipan(k, a as never),
  keluarkan_titipan: (k, a) => TW.keluarkanTitipan(k, a as never),
  edit_hpp_titipan: (k, a) => TW.editHppTitipan(k, a as never),
  catat_produk_keluar: (k, a) => TW.catatProdukKeluar(k, a as never),
  hapus_produk_keluar: (k, a) => TW.hapusProdukKeluar(k, a as never),
  stok_realtime: (k, a) => SO.stokRealtime(k, a as never),
  kartu_stok_harian: (k, a) => SO.kartuStokHarian(k, a as never),
  stok_belum_terpotong: (k, a) => SO.stokBelumTerpotong(k, a as never),
  menu_belum_terpotong: (k, a) => SO.menuBelumTerpotong(k, a as never),
  potong_susulan_stok: (k, a) => SO.potongSusulanStok(k, a as never),
  transfer_stok_outlet: (k, a) => SO.transferStokOutlet(k, a as never),
  tujuan_stok_outlet: (k) => SO.tujuanStokOutlet(k),
  kelola_stok_outlet: (k, a) => SK.kelolaStokOutlet(k, a as never),
  laporan_stok_outlet: (k, a) => SK.laporanStokOutlet(k, a as never),
  atur_resep_menu: (k, a) => MR.aturResepMenu(k, a as never),
  atur_varian_menu: (k, a) => MR.aturVarianMenu(k, a as never),
  atur_rumus_hpp: (k, a) => MR.aturRumusHpp(k, a as never),
  tambah_hpp: (k, a) => MR.tambahHpp(k, a as never),
  pergerakan_stok_gudang: (k, a) => GD.pergerakanStokGudang(k, a as never),
  forecast_stok: (k, a) => GD.forecastStok(k, a as never),
  atur_buffer_forecast: (k, a) => GD.aturBufferForecast(k, a as never),
  atur_dokumen_gudang_lengkap: (k, a) => GD.aturDokumenGudangLengkap(k, a as never),
  laporan_laba_gudang: (k, a) => GD.laporanLabaGudang(k, a as never),
  simpan_opname_terukur: (k, a) => OS.simpanOpnameTerukur(k, a as never),
  terima_belanja_bahan: (k, a) => OS.terimaBelanjaBahan(k, a as never),
  salin_katalog_outlet: (k, a) => OS.salinKatalogOutlet(k, a as never),
  cek_resep_menu: (k, a) => AS.cekResepMenu(k, a as never),
  analisis_menu_jam: (k, a) => AS.analisisMenuJam(k, a as never),
  persediaan_bulanan: (k, a) => AS.persediaanBulanan(k, a as never),
  atur_tabel_harian: (k, a) => AD.aturTabelHarian(k, a as never),
  ganti_nama_kategori_biaya: (k, a) => AD.gantiNamaKategoriBiaya(k, a as never),
  tambah_kategori_biaya: (k, a) => AD.tambahKategoriBiaya(k, a as never),
  simpan_laporan_internal: (k, a) => AD.simpanLaporanInternal(k, a as never),
  hapus_laporan_internal: (k, a) => AD.hapusLaporanInternal(k, a as never),
  karyawan_laporan: (k, a) => AD.karyawanLaporan(k, a as never),
  periode_laporan: (k, a) => AD.periodeLaporan(k, a as never),
  jam_penjualan_tanggal: (k, a) => AD.jamPenjualanTanggal(k, a as never),
  rekap_harian: (k, a) => AH.rekapHarian(k, a as never),
  rincian_harian: (k, a) => AH.rincianHarian(k, a as never),
  sesi_catatan_harian: (k, a) => AH.sesiCatatanHarian(k, a as never),
  riwayat_perbaikan_harian: (k, a) => AH.riwayatPerbaikanHarian(k, a as never),
  koreksi_biaya_final: (k, a) => AH.koreksiBiayaFinal(k, a as never),
  kelola_jadwal_harian: (k, a) => JM.kelolaJadwalHarian(k, a as never),
  laporan_marketing_diskon: (k, a) => JM.laporanMarketingDiskon(k, a as never),
  analisis_penjualan: (k, a) => JM.analisisPenjualan(k, a as never),
  kelola_laporan_lanjut: (k, a) => LL.kelolaLaporanLanjut(k, a as never),
  peserta_meeting_laporan: (k, a) => LL.pesertaMeetingLaporan(k, a as never),
  kontak_mitra_laporan: (k, a) => LL.kontakMitraLaporan(k, a as never),
  simpan_rekening_mitra_laporan: (k, a) => LL.simpanRekeningMitraLaporan(k, a as never),
  laporan_rincian_halaman: (k, a) => LP.laporanRincianHalaman(k, a as never),
  proyeksi_laporan: (k, a) => LP.proyeksiLaporan(k, a as never),
  absen_karyawan: (k, a) => HR.absenKaryawan(k, a as never),
  ajukan_izin: (k, a) => HR.ajukanIzin(k, a as never),
  ajukan_tukar: (k, a) => HR.ajukanTukar(k, a as never),
  atur_jatah_libur: (k, a) => HR.aturJatahLibur(k, a as never),
  batal_izin: (k, a) => HR.batalIzin(k, a as never),
  batal_izin_atasan: (k, a) => HR.batalIzinAtasan(k, a as never),
  batal_tukar: (k, a) => HR.batalTukar(k, a as never),
  jawab_tukar: (k, a) => HR.jawabTukar(k, a as never),
  putus_izin: (k, a) => HR.putusIzin(k, a as never),
  putus_tukar: (k, a) => HR.putusTukar(k, a as never),
  edit_absensi: (k, a) => HR.editAbsensi(k, a as never),
  atur_sdm: (k, a) => HJ.aturSdm(k, a as never),
  atur_status_staf: (k, a) => HJ.aturStatusStaf(k, a as never),
  terbitkan_jadwal: (k, a) => HJ.terbitkanJadwal(k, a as never),
  staf_jadwal: (k, a) => HJ.stafJadwal(k, a as never),
  jadwal_mitra_mingguan: (k, a) => HJ.jadwalMitraMingguan(k, a as never),
  daftar_foto_absen_hapus: (k, a) => HJ.daftarFotoAbsenHapus(k, a as never),
  pengaturan_retensi_foto: (k, a) => HJ.pengaturanRetensiFoto(k, a as never),
  antrean_foto_absen_bersih: (k, a) => RT.antreanFotoAbsenBersih(k, a as never),
  foto_absen_siapkan_hapus: (k, a) => RT.fotoAbsenSiapkanHapus(k, a as never),
  foto_absen_selesaikan_hapus: (k, a) => RT.fotoAbsenSelesaikanHapus(k, a as never),
  kosongkan_sampah: (k) => RT.kosongkanSampah(k),
  tutup_kas_otomatis: (k) => RT.tutupKasOtomatis(k),
  bni_inbound_config: (k, a) => IG.bniInboundConfig(k, a as never),
  bni_gateway_batas: (k, a) => IG.bniGatewayBatas(k, a as never),
  bni_inbound_receive: (k, a) => IG.bniInboundReceive(k, a as never),
  bni_gateway_konfigurasi: (k) => IG.bniGatewayKonfigurasi(k),
  bni_gateway_terima: (k, a) => IG.bniGatewayTerima(k, a as never),
  snap_sandbox_service: (k, a) => IG.snapSandboxService(k, a as never),
  snap_sandbox_admin: (k, a) => IG.snapSandboxAdmin(k, a as never),
  snap_bni_oauth_service: (k, a) => IG.snapBniOauthService(k, a as never),
  snap_bni_notif_service: (k, a) => IG.snapBniNotifService(k, a as never),
  id_staf_outlet: (k) => HJ.idStafOutlet(k),
  buka_penggajian: (k, a) => GF.bukaPenggajian(k, a as never),
  finalkan_penggajian: (k, a) => GF.finalkanPenggajian(k, a as never),
  ubah_manual_slip: (k, a) => GF.ubahManualSlip(k, a as never),
  simpan_rekening_sendiri: (k, a) => GF.simpanRekeningSendiri(k, a as never),
  jadwal_marketing_hari_ini: (k) => HJ.jadwalMarketingHariIni(k),
  karyawan_outlet_saya: (k) => HJ.karyawanOutletSaya(k),
  // RPC bernama dinamis yang terlewat (ditemukan saat aplikasi disambungkan, 1 Jan 2027)
  catat_pengeluaran_pos: (k, a) => TP.catatPengeluaranPos(k, a as never),
  catat_belanja_bahan: (k, a) => TP.catatBelanjaBahan(k, a as never),
  buat_setoran: (k, a) => TP.buatSetoran(k, a as never),
  panel_akses_pos_outlet: (k) => TP.panelAksesPosOutlet(k),
  catat_kasbon: (k, a) => TP.catatKasbon(k, a as never),
  verifikasi_setoran: (k, a) => TP.verifikasiSetoran(k, a as never),
  koreksi_rekonsiliasi: (k, a) => TP.koreksiRekonsiliasi(k, a as never),
  setujui_jam_gaji: (k, a) => TP.setujuiJamGaji(k, a as never),
  tolak_pengguna: (k, a) => TP.tolakPengguna(k, a as never),
  tolak_staf: (k, a) => TP.tolakStaf(k, a as never),
  laporan_operasional: (k, a) => LO.laporanOperasional(k, a as never),
  kirim_kiriman: (k, a) => TG.kirimKiriman(k, a as never),
  terima_kiriman: (k, a) => TG.terimaKiriman(k, a as never),
  batal_kiriman: (k, a) => TG.batalKiriman(k, a as never),
  periksa_kiriman: (k, a) => TG.periksaKiriman(k, a as never),
  selesaikan_selisih_kiriman: (k, a) => TG.selesaikanSelisihKiriman(k, a as never),
  atur_harga_jual_gudang: (k, a) => TG.aturHargaJualGudang(k, a as never),
  atur_pemeriksa_kiriman: (k, a) => TG.aturPemeriksaKiriman(k, a as never),
  atur_penyesuaian_invoice: (k, a) => TG.aturPenyesuaianInvoice(k, a as never),
  atur_telepon_gudang: (k, a) => TG.aturTeleponGudang(k, a as never),
  editor_dokumen_gudang: (k, a) => TG.editorDokumenGudang(k, a as never),
  outlet_dokumen_gudang: (k, a) => TG.outletDokumenGudang(k, a as never),
  proses_biaya_gudang: (k, a) => TG.prosesBiayaGudang(k, a as never),
  proses_opname_gudang: (k, a) => TG.prosesOpnameGudang(k, a as never),
  batal_bayar_subsidi: (k, a) => TG.batalBayarSubsidi(k, a as never),
  bayar_tagihan_subsidi: (k, a) => TG.bayarTagihanSubsidi(k, a as never),
  edit_tagihan_subsidi: (k, a) => TG.editTagihanSubsidi(k, a as never),
  akses_pos_staf: (k, a) => TT.aksesPosStaf(k, a as never),
  atur_tablet_pos: (k, a) => TT.aturTabletPos(k, a as never),
  email_login_staf: (k, a) => TT.emailLoginStaf(k, a as never),
  atur_operasional_outlet: (k, a) => TT.aturOperasionalOutlet(k, a as never),
  reset_akses_pos: (k, a) => TT.resetAksesPos(k, a as never),
  gabung_pos_tim: (k, a) => TT.gabungPosTim(k, a as never),
  kunci_pos_tim: (k, a) => TT.kunciPosTim(k, a as never),
  tutup_pos_tim: (k, a) => TT.tutupPosTim(k, a as never),
  perpanjang_pos_tim: (k, a) => TT.perpanjangPosTim(k, a as never),
  minta_tablet_pos: (k, a) => TT.mintaTabletPos(k, a as never),
  minta_pindah_pos: (k, a) => TT.mintaPindahPos(k, a as never),
  selesaikan_pindah_pos: (k, a) => TT.selesaikanPindahPos(k, a as never),
  batal_pindah_pos: (k, a) => TT.batalPindahPos(k, a as never),
  tutup_pos_lama: (k, a) => TT.tutupPosLama(k, a as never),
};

let HAK: Record<string, { anon: boolean; authenticated: boolean }> | null = null;
/** GRANT EXECUTE PostgreSQL: tamu (anon) vs pengguna login (authenticated). */
export function bolehEksekusi(nama: string, uid: string | null) {
  HAK ??= JSON.parse(readFileSync(path.join(process.cwd(), "database/mysql/akses/hak-rpc.json"), "utf8"));
  const h = HAK![nama];
  return Boolean(h && (uid ? h.authenticated : h.anon));
}

/** supabase.rpc(nama, argumen) versi MySQL. */
export async function panggilRpc(k: Konteks, nama: string, argumen: Args = {}) {
  if (!k.layanan && !bolehEksekusi(nama, k.uid)) throw new GalatRpc(`permission denied for function ${nama}`);
  const port = REGISTRI[nama];
  if (!port) throw new GalatRpc(`RPC ${nama} belum diport ke MySQL`);
  const hasil = await port(k, argumen);
  await jalankanTunda(k);
  return hasil;
}

/**
 * Pintu utama aplikasi: jalankan RPC dalam satu transaksi (setara satu panggilan PostgREST), lalu siarkan topik
 * realtime SETELAH COMMIT berhasil (rollback = tidak ada siaran, sama seperti realtime.send di PG).
 */
export async function rpcMysql(uid: string | null, nama: string, argumen: Args = {}) {
  if (process.env.KLIEN_DEBUG) console.log("[rpc] mulai", nama);
  const { transaksiPengguna } = await import("../db");
  let topik: string[] = [];
  const hasil = await transaksiPengguna(uid, async (c) => {
    const k: Konteks = { c, uid };
    try { const h = await panggilRpc(k, nama, argumen); topik = ambilTopik(k); return h; } catch (e) { buangTopik(k); throw e; }
  });
  terbitkan(topik);
  return hasil;
}
