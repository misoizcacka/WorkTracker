import Foundation

/// Simple file-based logger that mirrors Android's LocationFileLogger.
/// Writes logs to a rotating file in Library/Application Support/BackgroundLocation (excluded from
/// iCloud backups, not visible in the Files app) so workers can export and share them via the
/// diagnostics screen. Logs older than about 7 days are removed.
class LocationFileLogger {
  static let shared = LocationFileLogger()
  
  private let maxFileSizeBytes = 2_000_000  // 2MB max
  private static let logFileName = "location_tracking.log"
  private static let rotatedFileName = "location_tracking.log.1"
  /// The current file is rotated once it was created this long ago, the rotated file is deleted
  /// once it was last written this long ago.
  private let maxLogAge: TimeInterval = 7 * 24 * 60 * 60
  /// The age check runs at most this often.
  private let ageCheckInterval: TimeInterval = 60 * 60
  private var lastAgeCheckAt: Date?
  private let logFileURL: URL
  private let rotatedFileURL: URL
  
  private let queue = DispatchQueue(label: "LocationFileLogger", qos: .utility)

  /// ISO8601DateFormatter is thread-safe; one shared instance instead of one per line.
  private static let timestampFormatter = ISO8601DateFormatter()
  
  private init() {
    let fileManager = FileManager.default
    let base = fileManager.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
      ?? URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true)
    var directory = base.appendingPathComponent("BackgroundLocation", isDirectory: true)
    try? fileManager.createDirectory(at: directory, withIntermediateDirectories: true, attributes: nil)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try? directory.setResourceValues(values)

    logFileURL = directory.appendingPathComponent(LocationFileLogger.logFileName)
    rotatedFileURL = directory.appendingPathComponent(LocationFileLogger.rotatedFileName)

    // Older builds wrote the logs to Documents (backed up, visible in the Files app): delete them.
    if let documents = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first {
      for name in [LocationFileLogger.logFileName, LocationFileLogger.rotatedFileName] {
        let oldURL = documents.appendingPathComponent(name)
        if fileManager.fileExists(atPath: oldURL.path) {
          try? fileManager.removeItem(at: oldURL)
        }
      }
    }
    
    // Create file if it doesn't exist
    if !fileManager.fileExists(atPath: logFileURL.path) {
      fileManager.createFile(atPath: logFileURL.path, contents: nil)
    }
  }
  
  // MARK: - Public API
  
  func log(level: String, tag: String, message: String) {
    queue.async { [weak self] in
      self?.writeLog(level: level, tag: tag, message: message)
    }
  }
  
  func info(_ tag: String, _ message: String) {
    log(level: "I", tag: tag, message: message)
  }
  
  func warning(_ tag: String, _ message: String) {
    log(level: "W", tag: tag, message: message)
  }
  
  func error(_ tag: String, _ message: String) {
    log(level: "E", tag: tag, message: message)
  }
  
  func debug(_ tag: String, _ message: String) {
    log(level: "D", tag: tag, message: message)
  }
  
  func getRecentLogs(maxLines: Int) -> String {
    var result = ""
    queue.sync {
      guard let content = try? String(contentsOf: logFileURL, encoding: .utf8) else {
        return
      }
      let lines = content.split(separator: "\n", omittingEmptySubsequences: false)
      let recentLines = lines.suffix(maxLines)
      result = recentLines.joined(separator: "\n")
    }
    return result
  }
  
  /// The rotated file (older lines) followed by the current file.
  func exportAllLogs() -> String {
    var result = ""
    queue.sync {
      let rotated = (try? String(contentsOf: rotatedFileURL, encoding: .utf8)) ?? ""
      let current = (try? String(contentsOf: logFileURL, encoding: .utf8)) ?? ""
      let combined = rotated + current
      result = combined.isEmpty ? "No logs available" : combined
    }
    return result
  }
  
  func getLogStats() -> [String: Any] {
    var stats: [String: Any] = [:]
    queue.sync {
      guard let content = try? String(contentsOf: logFileURL, encoding: .utf8) else {
        stats = ["error": "Could not read log file"]
        return
      }
      
      let lines = content.split(separator: "\n", omittingEmptySubsequences: false)
      let fileSize = (try? FileManager.default.attributesOfItem(atPath: logFileURL.path)[.size] as? Int) ?? 0
      
      stats = [
        "totalLines": lines.count,
        "fileSizeBytes": fileSize,
        "fileSizeKB": fileSize / 1024,
        "maxSizeKB": maxFileSizeBytes / 1024,
        "logFilePath": logFileURL.path
      ]
    }
    return stats
  }
  
  func clearLogs() {
    queue.async { [weak self] in
      guard let self = self else { return }
      self.removeLogFiles()
      self.info("LocationFileLogger", "Logs cleared")
    }
  }

  /// Sign-out: deletes the current and the rotated log file and waits until they are gone.
  /// Writes no "cleared" line.
  func deleteAllLogs() {
    queue.sync {
      removeLogFiles()
    }
  }
  
  // MARK: - Private

  /// On `queue`. Deletes both files and starts an empty current file.
  private func removeLogFiles() {
    try? FileManager.default.removeItem(at: logFileURL)
    try? FileManager.default.removeItem(at: rotatedFileURL)
    FileManager.default.createFile(atPath: logFileURL.path, contents: nil)
  }

  // Numbers with 4+ decimals are coordinates in these logs (distances and accuracy are whole meters).
  // Round them to 2 decimals (~1 km) so the log files don't record a worker's precise movements (GDPR).
  private static let preciseNumber = try! NSRegularExpression(pattern: "-?\\d{1,3}\\.\\d{4,}")

  static func redact(_ message: String) -> String {
    let ns = message as NSString
    var result = message
    // Replace from the end so earlier ranges stay valid.
    for match in preciseNumber.matches(in: message, range: NSRange(location: 0, length: ns.length)).reversed() {
      guard let value = Double(ns.substring(with: match.range)),
            let range = Range(match.range, in: result) else { continue }
      result.replaceSubrange(range, with: String(format: "%.2f", value))
    }
    return result
  }
  
  private func writeLog(level: String, tag: String, message rawMessage: String) {
    let message = LocationFileLogger.redact(rawMessage)
    let timestamp = LocationFileLogger.timestampFormatter.string(from: Date())
    let logLine = "[\(timestamp)] \(level)/\(tag): \(message)\n"
    
    // Also log to console for Xcode debugging
    NSLog("[\(level)/\(tag)] \(message)")
    
    guard let data = logLine.data(using: .utf8) else { return }

    removeOldLogsIfDue()

    if !FileManager.default.fileExists(atPath: logFileURL.path) {
      FileManager.default.createFile(atPath: logFileURL.path, contents: nil)
    }
    
    if let fileHandle = try? FileHandle(forWritingTo: logFileURL) {
      fileHandle.seekToEndOfFile()
      fileHandle.write(data)
      try? fileHandle.close()
      
      // Check if rotation is needed
      rotateIfNeeded()
    }
  }

  /// On `queue`, at most hourly: deletes the rotated file if it was last written more than 7 days
  /// ago, and rotates the current file if it was created more than 7 days ago.
  private func removeOldLogsIfDue() {
    let now = Date()
    if let last = lastAgeCheckAt, now.timeIntervalSince(last) >= 0, now.timeIntervalSince(last) < ageCheckInterval {
      return
    }
    lastAgeCheckAt = now
    let fileManager = FileManager.default

    if let attrs = try? fileManager.attributesOfItem(atPath: rotatedFileURL.path),
       let modified = attrs[.modificationDate] as? Date,
       now.timeIntervalSince(modified) > maxLogAge {
      try? fileManager.removeItem(at: rotatedFileURL)
    }

    if let attrs = try? fileManager.attributesOfItem(atPath: logFileURL.path),
       let created = attrs[.creationDate] as? Date,
       now.timeIntervalSince(created) > maxLogAge {
      rotate()
    }
  }
  
  private func rotateIfNeeded() {
    guard let attrs = try? FileManager.default.attributesOfItem(atPath: logFileURL.path),
          let fileSize = attrs[.size] as? Int,
          fileSize > maxFileSizeBytes else {
      return
    }
    rotate()
    info("LocationFileLogger", "Log file rotated (exceeded \(maxFileSizeBytes / 1024)KB)")
  }

  /// On `queue`. Moves the current file to .log.1 (replacing it) and starts a new current file.
  private func rotate() {
    try? FileManager.default.removeItem(at: rotatedFileURL)
    try? FileManager.default.moveItem(at: logFileURL, to: rotatedFileURL)
    FileManager.default.createFile(atPath: logFileURL.path, contents: nil)
  }
}
