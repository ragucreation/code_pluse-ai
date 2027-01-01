import {clsx,type ClassValue} from 'clsx'
import {twMerge} from 'tailwind-merge'
export function cn(...values:ClassValue[]){return twMerge(clsx(values))}
export function cleanName(name:string){return name.replace(/\.zip$/i,'')}
