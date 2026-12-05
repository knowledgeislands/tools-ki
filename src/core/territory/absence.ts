import type { TerritoryAbsence } from './types.ts'

/** What is wrong with one member, and what puts it right. */
export const absenceText = (absence: TerritoryAbsence): string => {
  const { identity, key, path, declared } = absence
  switch (absence.condition) {
    case 'unregistered':
      return `member ${identity} is not registered; register its checkout with ki registry add, or drop it from territory_members if it was archived or deleted`
    case 'renamed':
      return `member ${identity} was renamed: ${key} at ${path} goes by ${declared}; bring territory_members, the registry and its .ki.toml to one name`
    case 'missing':
      return `member ${identity} has no checkout at ${path}, its registered path; clone it there again, or remove ${key} with ki registry remove`
    case 'unreadable':
      return `member ${identity} cannot be read at ${path}: ${absence.reason}`
    case 'elsewhere':
      return `member ${identity} names Capital ${declared} in ${path}; move it to that territory's territory_members or correct its capital`
  }
}
