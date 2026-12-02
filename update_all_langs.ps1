# Update all language files with missing keys

cd src/locales

$translations = @{
  'es' = @{
    assignments = @{
      noCurrentRate = 'No hay tarifa actual establecida'
      cannotAssignWithoutRate = 'Establecer una tarifa horaria antes de asignar'
      assignmentNotAddedTitle = 'Asignación no añadida'
      assignmentNotAddedMessage = 'El elemento se soltó fuera de cualquier área válida.'
      assignmentExistsTitle = 'Asignación existente'
      assignmentExistsMessage = 'Este elemento ya está asignado a este trabajador para este día.'
      assignmentAddedTitle = 'Asignación añadida'
      failedToAddTitle = 'Error al añadir asignación'
      failedToAddMessage = 'Ocurrió un error inesperado.'
      assignmentReorderedTitle = 'Asignación reordenada'
      failedToReorderTitle = 'Error al reordenar'
      failedToReorderMessage = 'Ocurrió un error inesperado.'
      assignmentMovedTitle = 'Asignación movida'
      failedToMoveTitle = 'Error al mover'
      failedToMoveMessage = 'Ocurrió un error inesperado.'
      assignmentDeletedTitle = 'Asignación eliminada'
      failedToDeleteTitle = 'Error al eliminar'
      failedToDeleteMessage = 'Ocurrió un error inesperado.'
      timeUpdatedTitle = 'Hora actualizada'
      failedToUpdateTimeTitle = 'Error al actualizar hora'
      failedToUpdateTimeMessage = 'Ocurrió un error inesperado.'
    }
    corrections = @{
      errorFetchingSessions = 'Error al obtener sesiones'
      errorTitle = 'Error'
      failedToCheckOut = 'Error al cerrar sesión del trabajador'
      successTitle = 'Éxito'
      sessionUpdated = 'Sesión de trabajo actualizada.'
      errorUpdatingSession = 'Error al actualizar sesión'
    }
    locations = @{
      errorTitle = 'Error'
      failedToLoad = 'Error al cargar ubicaciones.'
      successTitle = 'Éxito'
      locationDeleted = 'Ubicación eliminada.'
      failedToDelete = 'Error al eliminar ubicación.'
    }
  }
  'nl' = @{
    assignments = @{
      noCurrentRate = 'Geen actueel tarief ingesteld'
      cannotAssignWithoutRate = 'Stel een uurtarief in voor toewijzing'
      assignmentNotAddedTitle = 'Opdracht niet toegevoegd'
      assignmentNotAddedMessage = 'Item werd buiten een geldig gebied geplaatst.'
      assignmentExistsTitle = 'Opdracht bestaat al'
      assignmentExistsMessage = 'Dit item is al toegewezen aan deze medewerker voor deze dag.'
      assignmentAddedTitle = 'Opdracht toegevoegd'
      failedToAddTitle = 'Toevoegen mislukt'
      failedToAddMessage = 'Er is een onverwachte fout opgetreden.'
      assignmentReorderedTitle = 'Opdracht opnieuw geordend'
      failedToReorderTitle = 'Opnieuw ordenen mislukt'
      failedToReorderMessage = 'Er is een onverwachte fout opgetreden.'
      assignmentMovedTitle = 'Opdracht verplaatst'
      failedToMoveTitle = 'Verplaatsen mislukt'
      failedToMoveMessage = 'Er is een onverwachte fout opgetreden.'
      assignmentDeletedTitle = 'Opdracht verwijderd'
      failedToDeleteTitle = 'Verwijderen mislukt'
      failedToDeleteMessage = 'Er is een onverwachte fout opgetreden.'
      timeUpdatedTitle = 'Tijd bijgewerkt'
      failedToUpdateTimeTitle = 'Tijd bijwerken mislukt'
      failedToUpdateTimeMessage = 'Er is een onverwachte fout opgetreden.'
    }
    corrections = @{
      errorFetchingSessions = 'Fout bij ophalen sessies'
      errorTitle = 'Fout'
      failedToCheckOut = 'Uitchecken medewerker mislukt'
      successTitle = 'Succes'
      sessionUpdated = 'Werksessie bijgewerkt.'
      errorUpdatingSession = 'Fout bij bijwerken sessie'
    }
    locations = @{
      errorTitle = 'Fout'
      failedToLoad = 'Locaties laden mislukt.'
      successTitle = 'Succes'
      locationDeleted = 'Locatie verwijderd.'
      failedToDelete = 'Locatie verwijderen mislukt.'
    }
  }
  'pl' = @{
    assignments = @{
      noCurrentRate = 'Brak aktualnej stawki'
      cannotAssignWithoutRate = 'Ustaw stawkę godzinową przed przydzieleniem'
      assignmentNotAddedTitle = 'Przydział nie dodany'
      assignmentNotAddedMessage = 'Element został upuszczony poza prawidłowym obszarem.'
      assignmentExistsTitle = 'Przydział już istnieje'
      assignmentExistsMessage = 'Ten element jest już przydzielony do tego pracownika na ten dzień.'
      assignmentAddedTitle = 'Przydział dodany'
      failedToAddTitle = 'Nie udało się dodać przydziału'
      failedToAddMessage = 'Wystąpił nieoczekiwany błąd.'
      assignmentReorderedTitle = 'Przydział przestawiony'
      failedToReorderTitle = 'Nie udało się przestawić'
      failedToReorderMessage = 'Wystąpił nieoczekiwany błąd.'
      assignmentMovedTitle = 'Przydział przeniesiony'
      failedToMoveTitle = 'Nie udało się przenieść'
      failedToMoveMessage = 'Wystąpił nieoczekiwany błąd.'
      assignmentDeletedTitle = 'Przydział usunięty'
      failedToDeleteTitle = 'Nie udało się usunąć'
      failedToDeleteMessage = 'Wystąpił nieoczekiwany błąd.'
      timeUpdatedTitle = 'Czas zaktualizowany'
      failedToUpdateTimeTitle = 'Nie udało się zaktualizować czasu'
      failedToUpdateTimeMessage = 'Wystąpił nieoczekiwany błąd.'
    }
    corrections = @{
      errorFetchingSessions = 'Błąd pobierania sesji'
      errorTitle = 'Błąd'
      failedToCheckOut = 'Nie udało się wymeldować pracownika'
      successTitle = 'Sukces'
      sessionUpdated = 'Sesja robocza zaktualizowana.'
      errorUpdatingSession = 'Błąd aktualizacji sesji'
    }
    locations = @{
      errorTitle = 'Błąd'
      failedToLoad = 'Nie udało się załadować lokalizacji.'
      successTitle = 'Sukces'
      locationDeleted = 'Lokalizacja usunięta.'
      failedToDelete = 'Nie udało się usunąć lokalizacji.'
    }
  }
  'sv' = @{
    assignments = @{
      noCurrentRate = 'Ingen aktuell taxa inställd'
      cannotAssignWithoutRate = 'Ställ in en timtaxa före tilldelning'
      assignmentNotAddedTitle = 'Uppdrag ej tillagt'
      assignmentNotAddedMessage = 'Objektet släpptes utanför ett giltigt område.'
      assignmentExistsTitle = 'Uppdrag finns redan'
      assignmentExistsMessage = 'Detta objekt är redan tilldelat den här medarbetaren för denna dag.'
      assignmentAddedTitle = 'Uppdrag tillagt'
      failedToAddTitle = 'Misslyckades lägga till uppdrag'
      failedToAddMessage = 'Ett oväntat fel inträffade.'
      assignmentReorderedTitle = 'Uppdrag omarrangerat'
      failedToReorderTitle = 'Misslyckades ändra ordning'
      failedToReorderMessage = 'Ett oväntat fel inträffade.'
      assignmentMovedTitle = 'Uppdrag flyttat'
      failedToMoveTitle = 'Misslyckades flytta'
      failedToMoveMessage = 'Ett oväntat fel inträffade.'
      assignmentDeletedTitle = 'Uppdrag raderat'
      failedToDeleteTitle = 'Misslyckades radera'
      failedToDeleteMessage = 'Ett oväntat fel inträffade.'
      timeUpdatedTitle = 'Tid uppdaterad'
      failedToUpdateTimeTitle = 'Misslyckades uppdatera tid'
      failedToUpdateTimeMessage = 'Ett oväntat fel inträffade.'
    }
    corrections = @{
      errorFetchingSessions = 'Fel vid hämtning av sessioner'
      errorTitle = 'Fel'
      failedToCheckOut = 'Misslyckades checka ut medarbetare'
      successTitle = 'Framgång'
      sessionUpdated = 'Arbetssession uppdaterad.'
      errorUpdatingSession = 'Fel vid uppdatering av session'
    }
    locations = @{
      errorTitle = 'Fel'
      failedToLoad = 'Misslyckades ladda platser.'
      successTitle = 'Framgång'
      locationDeleted = 'Plats raderad.'
      failedToDelete = 'Misslyckades radera plats.'
    }
  }
  'sr' = @{
    assignments = @{
      noCurrentRate = 'Nema podešene satnice'
      cannotAssignWithoutRate = 'Podesite satnicu pre dodeljivanja'
      assignmentNotAddedTitle = 'Dodeljivanje nije dodato'
      assignmentNotAddedMessage = 'Stavka je ispuštena van važeće oblasti.'
      assignmentExistsTitle = 'Dodeljivanje već postoji'
      assignmentExistsMessage = 'Ova stavka je već dodeljena ovom radniku za ovaj dan.'
      assignmentAddedTitle = 'Dodeljivanje dodato'
      failedToAddTitle = 'Nije uspelo dodavanje dodeljivanja'
      failedToAddMessage = 'Došlo je do neočekivane greške.'
      assignmentReorderedTitle = 'Dodeljivanje preraspoređeno'
      failedToReorderTitle = 'Preraspoređivanje nije uspelo'
      failedToReorderMessage = 'Došlo je do neočekivane greške.'
      assignmentMovedTitle = 'Dodeljivanje pomereno'
      failedToMoveTitle = 'Pomeranje nije uspelo'
      failedToMoveMessage = 'Došlo je do neočekivane greške.'
      assignmentDeletedTitle = 'Dodeljivanje obrisano'
      failedToDeleteTitle = 'Brisanje nije uspelo'
      failedToDeleteMessage = 'Došlo je do neočekivane greške.'
      timeUpdatedTitle = 'Vreme ažurirano'
      failedToUpdateTimeTitle = 'Ažuriranje vremena nije uspelo'
      failedToUpdateTimeMessage = 'Došlo je do neočekivane greške.'
    }
    corrections = @{
      errorFetchingSessions = 'Greška pri preuzimanju sesija'
      errorTitle = 'Greška'
      failedToCheckOut = 'Odjava radnika nije uspela'
      successTitle = 'Uspeh'
      sessionUpdated = 'Radna sesija ažurirana.'
      errorUpdatingSession = 'Greška pri ažuriranju sesije'
    }
    locations = @{
      errorTitle = 'Greška'
      failedToLoad = 'Nije uspelo učitavanje lokacija.'
      successTitle = 'Uspeh'
      locationDeleted = 'Lokacija obrisana.'
      failedToDelete = 'Nije uspelo brisanje lokacije.'
    }
  }
}

foreach ($lang in @('es', 'nl', 'pl', 'sv', 'sr')) {
  $json = Get-Content "$lang.json" | ConvertFrom-Json
  
  # Add assignments keys
  foreach ($key in $translations[$lang].assignments.Keys) {
    $json.manager.assignments | Add-Member -NotePropertyName $key -NotePropertyValue $translations[$lang].assignments[$key] -Force
  }
  
  # Add corrections keys
  foreach ($key in $translations[$lang].corrections.Keys) {
    $json.manager.corrections | Add-Member -NotePropertyName $key -NotePropertyValue $translations[$lang].corrections[$key] -Force
  }
  
  # Add locations keys
  foreach ($key in $translations[$lang].locations.Keys) {
    $json.manager.locations | Add-Member -NotePropertyName $key -NotePropertyValue $translations[$lang].locations[$key] -Force
  }
  
  $json | ConvertTo-Json -Depth 10 | Set-Content "$lang.json" -Encoding UTF8
  Write-Host "✓ Updated $lang" -ForegroundColor Green
}

Write-Host "`n✅ ALL LANGUAGES UPDATED!" -ForegroundColor Cyan
