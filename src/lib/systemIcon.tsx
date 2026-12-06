import type { ComponentType, SVGProps } from 'react';
import {
  SiUbuntu, SiDebian, SiCentos, SiAlmalinux, SiRockylinux, SiArchlinux,
  SiFedora, SiRedhat, SiAlpinelinux, SiOpensuse, SiKalilinux, SiManjaro,
  SiGentoo, SiLinuxmint, SiNixos, SiAndroid, SiFreebsd, SiOpenbsd,
  SiApple, SiLinux, SiDocker, SiKubernetes, SiProxmox, SiVmware, SiQemu,
  SiIntel, SiAmd, SiNvidia, SiArm, SiQualcomm, SiMediatek, SiRaspberrypi,
} from 'react-icons/si';
import { FaWindows } from 'react-icons/fa';
import { Box, CircuitBoard, Cpu, Layers, Monitor, Server } from 'lucide-react';

type IconComponent = ComponentType<SVGProps<SVGSVGElement> & { className?: string }>;
type Entry = [string[], IconComponent, string, string?];
const TABLES: Record<SystemIconKind, { entries: Entry[]; fallback: [IconComponent, string] }> = {
  os: {
    fallback: [Monitor, 'OS'],
    entries: [
      [['ubuntu'], SiUbuntu, 'Ubuntu', '#E95420'],
      [['linux mint', 'linuxmint'], SiLinuxmint, 'Linux Mint', '#86BE43'],
      [['debian'], SiDebian, 'Debian', '#A81D33'],
      [['almalinux', 'alma linux', 'alma'], SiAlmalinux, 'AlmaLinux', '#0D597F'],
      [['rocky'], SiRockylinux, 'Rocky Linux', '#10B981'],
      [['centos'], SiCentos, 'CentOS', '#262577'],
      [['red hat', 'redhat', 'rhel'], SiRedhat, 'Red Hat', '#EE0000'],
      [['fedora'], SiFedora, 'Fedora', '#51A2DA'],
      [['arch'], SiArchlinux, 'Arch Linux', '#1793D1'],
      [['manjaro'], SiManjaro, 'Manjaro', '#35BF5C'],
      [['alpine'], SiAlpinelinux, 'Alpine', '#0D597F'],
      [['opensuse', 'suse'], SiOpensuse, 'openSUSE', '#73BA25'],
      [['kali'], SiKalilinux, 'Kali', '#557C94'],
      [['gentoo'], SiGentoo, 'Gentoo', '#54487A'],
      [['nixos', 'nix os'], SiNixos, 'NixOS', '#5277C3'],
      [['android'], SiAndroid, 'Android', '#3DDC84'],
      [['freebsd'], SiFreebsd, 'FreeBSD', '#AB2B28'],
      [['openbsd'], SiOpenbsd, 'OpenBSD', '#F2CA30'],
      [['darwin', 'macos', 'mac os', 'osx', 'os x'], SiApple, 'macOS', '#999999'],
      [['windows', 'winserver', 'win '], FaWindows, 'Windows', '#0078D6'],
      [['linux', 'gnu'], SiLinux, 'Linux', '#FCC624'],
    ],
  },
  arch: {
    fallback: [Layers, 'Arch'],
    entries: [
      [['aarch64', 'arm64'], CircuitBoard, 'ARM64'],
      [['armv7', 'armv6', 'armhf', 'arm'], CircuitBoard, 'ARM'],
      [['x86_64', 'amd64', 'x64'], Cpu, 'x86_64'],
      [['i386', 'i686', 'x86'], Cpu, 'x86'],
      [['riscv64', 'riscv'], Cpu, 'RISC-V'],
      [['mips'], Cpu, 'MIPS'],
      [['ppc', 'powerpc'], Cpu, 'PowerPC'],
      [['s390'], Cpu, 's390x'],
      [['loong', 'loongarch'], Cpu, 'LoongArch'],
    ],
  },
  virt: {
    fallback: [Box, 'Virtualization'],
    entries: [
      [['docker', 'lxc', 'lxd', 'container'], SiDocker, 'Container', '#2496ED'],
      [['kubernetes', 'k8s'], SiKubernetes, 'Kubernetes', '#326CE5'],
      [['proxmox', 'pve'], SiProxmox, 'Proxmox', '#E57000'],
      [['vmware', 'esxi', 'vsphere'], SiVmware, 'VMware', '#607078'],
      [['kvm', 'qemu'], SiQemu, 'KVM/QEMU', '#FF6600'],
      [['xen'], Server, 'Xen'],
      [['hyper-v', 'hyperv'], FaWindows, 'Hyper-V', '#0078D6'],
      [['openvz', 'vz'], Box, 'OpenVZ'],
      [['vbox', 'virtualbox'], Box, 'VirtualBox'],
    ],
  },
  cpu: {
    fallback: [Cpu, 'CPU'],
    entries: [
      [['intel', 'xeon', 'pentium', 'celeron', 'core i', 'core(tm)'], SiIntel, 'Intel', '#0071C5'],
      [['amd', 'epyc', 'ryzen', 'threadripper', 'opteron'], SiAmd, 'AMD', '#ED1C24'],
      [['apple m1', 'apple m2', 'apple m3', 'apple m4', 'apple silicon'], SiApple, 'Apple Silicon', '#A2AAAD'],
      [['raspberry', 'bcm2'], SiRaspberrypi, 'Raspberry Pi', '#A22846'],
      [['snapdragon', 'qualcomm', 'kryo'], SiQualcomm, 'Qualcomm', '#3253DC'],
      [['mediatek', 'mtk', 'dimensity', 'helio'], SiMediatek, 'MediaTek', '#EC9430'],
      [['ampere', 'neoverse', 'cortex', 'arm '], SiArm, 'ARM', '#0091BD'],
      [['loongson', 'loong'], CircuitBoard, 'Loongson'],
      [['hygon'], CircuitBoard, 'Hygon'],
      [['phytium', 'feiteng'], CircuitBoard, 'Phytium'],
    ],
  },
  gpu: {
    fallback: [Box, 'GPU'],
    entries: [
      [['nvidia', 'geforce', 'quadro', 'tesla', 'rtx', 'gtx'], SiNvidia, 'NVIDIA', '#76B900'],
      [['radeon', 'amd '], SiAmd, 'AMD Radeon', '#ED1C24'],
      [['intel', 'arc', 'iris', 'uhd graphics', 'hd graphics'], SiIntel, 'Intel Graphics', '#0071C5'],
      [['apple', 'm1', 'm2', 'm3', 'm4'], SiApple, 'Apple GPU', '#A2AAAD'],
      [['mali', 'adreno'], SiArm, 'Mobile GPU', '#0091BD'],
    ],
  },
};

export type SystemIconKind = 'os' | 'arch' | 'virt' | 'cpu' | 'gpu';
export interface SystemIconProps extends SVGProps<SVGSVGElement> {
  kind: SystemIconKind;
  value: string | undefined | null;
  useBrandColor?: boolean;
  className?: string;
}

export function SystemIcon({ kind, value, useBrandColor, style, ...rest }: SystemIconProps) {
  const { entries, fallback } = TABLES[kind];
  let Icon = fallback[0];
  let label = fallback[1];
  let brand: string | undefined;
  if (value) {
    const s = value.toLowerCase();
    for (const [keywords, ic, lbl, br] of entries) {
      if (keywords.some(k => s.includes(k))) {
        Icon = ic; label = lbl; brand = br;
        break;
      }
    }
  }
  const isHidden = rest['aria-hidden'] === true || rest['aria-hidden'] === 'true';
  return (
    <Icon
      aria-label={isHidden ? undefined : label}
      style={useBrandColor && brand ? { color: brand, ...style } : style}
      {...rest}
    />
  );
}
